package se.lernia.snowy.weather;

import java.net.http.HttpClient;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import se.lernia.snowy.weather.WeatherDetails.PrecipitationRange;
import se.lernia.snowy.weather.WeatherDetails.PrecipitationType;

@Service
public class WeatherService {

    private static final String BASE_URL = "https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1";
    private static final String PARAMETERS = "air_temperature,wind_speed,precipitation_amount_mean,"
            + "precipitation_amount_min,precipitation_amount_max,symbol_code,predominant_precipitation_type_at_surface";
    private static final Duration CHECK_INTERVAL = Duration.ofMinutes(1);
    private static final ZoneId FORECAST_ZONE = ZoneId.of("Europe/Stockholm");
    private static final Duration HOUR = Duration.ofHours(1);
    private static final int FORECAST_HOURS = 24;
    private static final int CACHED_POINTS = 32;
    private static final List<String> WEATHER_SYMBOLS = List.of(
            "Klart", "Nästan klart", "Växlande molnighet", "Halvklart", "Molnigt", "Mulet", "Dimma",
            "Lätta regnskurar", "Regnskurar", "Kraftiga regnskurar", "Åskskurar",
            "Lätta byar med snöblandat regn", "Byar med snöblandat regn", "Kraftiga byar med snöblandat regn",
            "Lätta snöbyar", "Snöbyar", "Kraftiga snöbyar", "Lätt regn", "Regn", "Kraftigt regn", "Åska",
            "Lätt snöblandat regn", "Snöblandat regn", "Kraftigt snöblandat regn",
            "Lätt snöfall", "Snöfall", "Kraftigt snöfall"
    );

    private final RestClient client;
    private final Clock clock;
    private final Map<Point, PointForecast> forecasts = Collections.synchronizedMap(new LinkedHashMap<>(32, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<Point, PointForecast> eldest) {
            return size() > CACHED_POINTS;
        }
    });
    private Instant nextPublicationCheck = Instant.MIN;
    private Instant publishedAt;

    public WeatherService() {
        this(createClient(), Clock.systemUTC());
    }

    public WeatherService(RestClient client, Clock clock) {
        this.client = client;
        this.clock = clock;
    }

    public WeatherForecast forecast(double latitude, double longitude) {
        PointForecast point = loadForecast(latitude, longitude);
        return currentForecast(point, latitude, longitude, clock.instant());
    }

    public RemainingDayPrecipitation remainingDayPrecipitation(double latitude, double longitude) {
        WeatherDetails details = forecastDetails(latitude, longitude);
        ZonedDateTime from = details.precipitationFrom().atZone(FORECAST_ZONE);
        ZonedDateTime midnight = from.toLocalDate().plusDays(1).atStartOfDay(FORECAST_ZONE);
        long hours = Duration.between(from, midnight).toHours();
        Double total = details.todayPrecipitationMm();
        return new RemainingDayPrecipitation(from, total == null ? null : total / hours);
    }

    public record RemainingDayPrecipitation(ZonedDateTime from, Double averageMmPerHour) {
    }

    public Double totalPrecipitationFor24Hours(double latitude, double longitude, Instant from) {
        var steps = stepsByEnd(loadForecast(latitude, longitude));
        double total = 0;
        for (int hour = 0; hour < FORECAST_HOURS; hour++) {
            Instant start = from.plus(HOUR.multipliedBy(hour));
            Instant end = start.plus(HOUR);
            Double amount = hourlyPrecipitation(start, steps.get(end));
            if (amount == null) {
                return null;
            }
            total += amount;
        }
        return total;
    }

    WeatherDetails forecastDetails(double latitude, double longitude) {
        PointForecast point = loadForecast(latitude, longitude);
        Instant now = clock.instant();
        WeatherForecast current = currentForecast(point, latitude, longitude, now);
        var localNow = now.atZone(FORECAST_ZONE);
        Instant from = localNow.truncatedTo(ChronoUnit.HOURS).toInstant();
        Instant midnight = localNow.toLocalDate().plusDays(1).atStartOfDay(FORECAST_ZONE).toInstant();
        var steps = stepsByEnd(point);

        List<WeatherDetails.Hour> hourly = new ArrayList<>(FORECAST_HOURS);
        int hoursUntilMidnight = (int) Duration.between(from, midnight).toHours();
        double todayTotal = 0;
        boolean completeToday = true;
        PrecipitationRange todayRange = new PrecipitationRange(0, 0);
        for (int hour = 0; hour < Math.max(hoursUntilMidnight, FORECAST_HOURS); hour++) {
            Instant start = from.plus(HOUR.multipliedBy(hour));
            Instant end = start.plus(HOUR);
            ForecastStep step = steps.get(end);
            WeatherDetails.Hour forecastHour = hourForecast(start, end, step);
            if (hour < FORECAST_HOURS) {
                hourly.add(forecastHour);
            }
            if (hour < hoursUntilMidnight) {
                PrecipitationRange range = forecastHour.precipitationRange();
                todayRange = todayRange != null && range != null ? todayRange.plus(range) : null;
                if (forecastHour.precipitationMm() == null) {
                    completeToday = false;
                } else {
                    todayTotal += forecastHour.precipitationMm();
                }
            }
        }

        return new WeatherDetails(current, from, completeToday ? todayTotal : null, todayRange, List.copyOf(hourly));
    }

    private static Map<Instant, ForecastStep> stepsByEnd(PointForecast point) {
        Map<Instant, ForecastStep> steps = new HashMap<>();
        for (ForecastStep step : point.timeSeries()) {
            if (step != null && step.time() != null) {
                steps.putIfAbsent(step.time(), step);
            }
        }
        return steps;
    }

    private static Double hourlyPrecipitation(Instant start, ForecastStep step) {
        return step != null && start.equals(step.intervalParametersStartTime()) ? step.precipitationAmount() : null;
    }

    private static WeatherDetails.Hour hourForecast(Instant start, Instant end, ForecastStep step) {
        if (step == null) {
            return new WeatherDetails.Hour(start, end, null, null, null, null, null, null);
        }

        boolean matchesInterval = start.equals(step.intervalParametersStartTime());
        return new WeatherDetails.Hour(start, end, step.value("air_temperature"),
                hourlyPrecipitation(start, step),
                matchesInterval ? step.precipitationRange() : null,
                step.nonNegativeValue("wind_speed"), step.description(),
                matchesInterval ? step.precipitationType() : null);
    }

    private static WeatherForecast currentForecast(PointForecast point, double latitude, double longitude, Instant now) {
        ForecastStep step = point.timeSeries().stream()
                .filter(Objects::nonNull)
                .filter(candidate -> candidate.time() != null && !candidate.time().isBefore(now))
                .min(Comparator.comparing(ForecastStep::time))
                .orElseThrow(Unavailable::new);

        return new WeatherForecast(latitude, longitude, step.value("air_temperature"), step.precipitationRate(),
                step.nonNegativeValue("wind_speed"), step.description(), step.time(), "SMHI");
    }

    private PointForecast loadForecast(double latitude, double longitude) {
        if (!Double.isFinite(latitude) || Math.abs(latitude) > 90
                || !Double.isFinite(longitude) || Math.abs(longitude) > 180) {
            throw new IllegalArgumentException("Invalid forecast coordinates");
        }

        try {
            Instant publication = latestPublication();
            Point point = new Point(latitude, longitude);
            PointForecast forecast = forecasts.get(point);
            if (forecast == null || forecast.createdTime().isBefore(publication)) {
                // SMHI ignores the fields after the first one if the commas in the parameter list are escaped.
                PointForecast updated = client.get()
                        .uri("/geotype/point/lon/{longitude}/lat/{latitude}/data.json?timeseries=30&parameters=" + PARAMETERS,
                                longitude, latitude)
                        .retrieve()
                        .body(PointForecast.class);
                if (updated == null || updated.createdTime() == null || updated.createdTime().isBefore(publication)
                        || updated.timeSeries() == null) {
                    throw new Unavailable();
                }
                forecast = forecasts.merge(point, updated,
                        (current, incoming) -> current.createdTime().isAfter(incoming.createdTime()) ? current : incoming);
            }

            return forecast;
        } catch (RestClientException exception) {
            throw new Unavailable(exception);
        }
    }

    private synchronized Instant latestPublication() {
        if (!clock.instant().isBefore(nextPublicationCheck)) {
            publishedAt = null;
            try {
                Publication publication = client.get().uri("/createdtime.json").retrieve().body(Publication.class);
                if (publication != null) {
                    publishedAt = publication.createdTime();
                }
            } finally {
                nextPublicationCheck = clock.instant().plus(CHECK_INTERVAL);
            }
        }

        if (publishedAt == null) {
            throw new Unavailable();
        }
        return publishedAt;
    }

    private static RestClient createClient() {
        var http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
        var requestFactory = new JdkClientHttpRequestFactory(http);
        requestFactory.setReadTimeout(Duration.ofSeconds(5));
        return RestClient.builder().baseUrl(BASE_URL).requestFactory(requestFactory).build();
    }

    private record Point(double latitude, double longitude) {
    }

    private record Publication(Instant createdTime) {
    }

    private record PointForecast(Instant createdTime, List<ForecastStep> timeSeries) {
    }

    private record ForecastStep(Instant time, Instant intervalParametersStartTime, Map<String, Double> data) {
        Double value(String parameter) {
            Double value = data == null ? null : data.get(parameter);
            return value == null || !Double.isFinite(value) || value == 9999 ? null : value;
        }

        Double nonNegativeValue(String parameter) {
            Double value = value(parameter);
            return value == null || value < 0 ? null : value;
        }

        Double precipitationRate() {
            Double amount = precipitationAmount();
            if (amount == null || intervalParametersStartTime == null) {
                return null;
            }
            long seconds = Duration.between(intervalParametersStartTime, time).toSeconds();
            // SMHI gives kg/m² for the interval. One kg/m² of water corresponds to one mm of precipitation.
            return seconds > 0 ? amount * 3600 / seconds : null;
        }

        Double precipitationAmount() {
            return nonNegativeValue("precipitation_amount_mean");
        }

        PrecipitationRange precipitationRange() {
            Double min = nonNegativeValue("precipitation_amount_min");
            Double max = nonNegativeValue("precipitation_amount_max");
            return min == null || max == null || min > max ? null : new PrecipitationRange(min, max);
        }

        PrecipitationType precipitationType() {
            Double code = value("predominant_precipitation_type_at_surface");
            if (code == null || code != code.intValue()) {
                return null;
            }
            return switch (code.intValue()) {
                case 1, 11 -> PrecipitationType.RAIN;
                case 5, 6 -> PrecipitationType.SNOW;
                case 7 -> PrecipitationType.MIXED;
                default -> null;
            };
        }

        String description() {
            Double value = value("symbol_code");
            if (value == null || value < 1 || value > WEATHER_SYMBOLS.size() || value != value.intValue()) {
                return null;
            }
            return WEATHER_SYMBOLS.get(value.intValue() - 1);
        }
    }

    public static final class Unavailable extends RuntimeException {
        public Unavailable() {
            this(null);
        }

        private Unavailable(Throwable cause) {
            super("SMHI forecast unavailable", cause);
        }
    }
}
