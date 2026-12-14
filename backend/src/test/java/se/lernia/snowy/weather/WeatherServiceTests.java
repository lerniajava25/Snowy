package se.lernia.snowy.weather;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.InstantSource;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.client.RestClient;
import se.lernia.snowy.weather.WeatherDetails.PrecipitationRange;
import se.lernia.snowy.weather.WeatherDetails.PrecipitationType;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServiceUnavailable;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class WeatherServiceTests {

    private static final String BASE_URL = "https://smhi.test/api/category/snow1g/version/1";
    private static final String PITEA = BASE_URL + "/geotype/point/lon/21.48/lat/65.32/data.json";
    private static final String PUBLICATION = "2026-12-04T10:13:45Z";
    private static final String NEW_PUBLICATION = "2026-12-04T10:28:45Z";
    private final RestClient.Builder builder = RestClient.builder().baseUrl(BASE_URL);
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
    private Instant now;
    private final InstantSource clock = () -> now;
    private final WeatherService service = new WeatherService(builder.build(), clock.withZone(ZoneOffset.UTC));
    private String fixture;

    @BeforeEach
    void startBetweenForecastTimes() throws IOException {
        setTime("2026-12-04T10:15:00Z");
        fixture = new ClassPathResource("smhi/point-forecast.json").getContentAsString(StandardCharsets.UTF_8);
    }

    @Test
    void refreshesPointOnlyWhenLatestPublicationChanges() {
        expectPublication(PUBLICATION);
        expectPoint(fixture);
        expectPublication(PUBLICATION);
        expectPublication(NEW_PUBLICATION);
        expectPoint(fixture.replace(PUBLICATION, NEW_PUBLICATION).replace("-3.2", "-1.6"));

        WeatherForecast initial = service.forecast(65.32, 21.48);
        assertThat(initial).isEqualTo(new WeatherForecast(65.32, 21.48, -3.2, 2.0, 4.1,
                "Snöfall", Instant.parse("2026-12-04T13:00:00Z"), "SMHI"));
        assertThat(service.forecast(65.32, 21.48)).isEqualTo(initial);

        setTime("2026-12-04T10:16:00Z");
        assertThat(service.forecast(65.32, 21.48)).isEqualTo(initial);

        setTime("2026-12-04T10:29:00Z");
        assertThat(service.forecast(65.32, 21.48).temperatureC()).isEqualTo(-1.6);
        server.verify();
    }

    @Test
    void usesForecastValidityAndPreservesMissingValues() {
        expectPublication(PUBLICATION);
        expectPoint(fixture);
        setTime("2026-12-04T13:01:00Z");

        assertThat(service.forecast(65.32, 21.48)).isEqualTo(new WeatherForecast(65.32, 21.48, null, null, null,
                null, Instant.parse("2026-12-04T16:00:00Z"), "SMHI"));
        server.verify();
    }

    @Test
    void totalsTheCurrentForecastHourThroughSwedishMidnight() {
        setTime("2026-12-04T21:15:00Z");
        expectPublication(PUBLICATION);
        expectPoint("""
                {
                  "createdTime": "%s",
                  "timeSeries": [
                    {"time": "2026-12-04T22:00:00Z", "intervalParametersStartTime": "2026-12-04T21:00:00Z",
                     "data": {"air_temperature": -2, "precipitation_amount_mean": 1.5,
                              "precipitation_amount_min": 1.0, "precipitation_amount_max": 2.0,
                              "symbol_code": 6, "predominant_precipitation_type_at_surface": 5}},
                    {"time": "2026-12-04T23:00:00Z", "intervalParametersStartTime": "2026-12-04T22:00:00Z",
                     "data": {"precipitation_amount_mean": 0.5,
                              "precipitation_amount_min": 0.0, "precipitation_amount_max": 1.0,
                              "predominant_precipitation_type_at_surface": 7}},
                    {"time": "2026-12-05T00:00:00Z", "intervalParametersStartTime": "2026-12-04T23:00:00Z",
                     "data": {"precipitation_amount_mean": 3,
                              "precipitation_amount_min": 2.0, "precipitation_amount_max": 4.0,
                              "predominant_precipitation_type_at_surface": 1}},
                    {"time": "2026-12-05T01:00:00Z", "intervalParametersStartTime": "2026-12-05T00:00:00Z",
                     "data": {"precipitation_amount_mean": 0,
                              "precipitation_amount_min": 0, "precipitation_amount_max": 0,
                              "predominant_precipitation_type_at_surface": 0}}
                  ]
                }
                """.formatted(PUBLICATION));

        WeatherDetails details = service.forecastDetails(65.32, 21.48);

        assertThat(details.precipitationFrom()).isEqualTo(Instant.parse("2026-12-04T21:00:00Z"));
        assertThat(details.todayPrecipitationMm()).isEqualTo(2.0);
        assertThat(service.remainingDayPrecipitation(65.32, 21.48).averageMmPerHour()).isEqualTo(1.0);
        assertThat(details.todayPrecipitationRange()).isEqualTo(new PrecipitationRange(1.0, 3.0));
        assertThat(details.hourly()).hasSize(24);
        assertThat(details.hourly().subList(0, 5)).extracting(WeatherDetails.Hour::precipitationMm)
                .containsExactly(1.5, 0.5, 3.0, 0.0, null);
        assertThat(details.hourly().subList(0, 5)).extracting(WeatherDetails.Hour::precipitationRange)
                .containsExactly(new PrecipitationRange(1.0, 2.0), new PrecipitationRange(0.0, 1.0),
                        new PrecipitationRange(2.0, 4.0), new PrecipitationRange(0.0, 0.0), null);
        assertThat(details.hourly().getFirst().description()).isEqualTo("Mulet");
        assertThat(details.hourly().subList(0, 5)).extracting(WeatherDetails.Hour::precipitationType)
                .containsExactly(PrecipitationType.SNOW, PrecipitationType.MIXED, PrecipitationType.RAIN, null, null);
        server.verify();
    }

    @Test
    void doesNotReportAPartialTotalOrPresentAThreeHourAmountAsOneHour() {
        expectPublication(PUBLICATION);
        expectPoint(fixture);

        WeatherDetails details = service.forecastDetails(65.32, 21.48);

        assertThat(details.todayPrecipitationMm()).isNull();
        assertThat(service.remainingDayPrecipitation(65.32, 21.48).averageMmPerHour()).isNull();
        assertThat(details.todayPrecipitationRange()).isNull();
        assertThat(details.hourly().get(2).temperatureC()).isEqualTo(-3.2);
        assertThat(details.hourly().get(2).precipitationMm()).isNull();
        assertThat(details.hourly().get(2).precipitationRange()).isNull();
        server.verify();
    }

    @Test
    void servesAZeroRangeForADryForecastAndPreservesAMissingRange() throws Exception {
        setTime("2026-12-04T22:15:00Z");
        expectPublication(PUBLICATION);
        expectPoint("""
                {"createdTime": "%s", "timeSeries": [
                  {"time": "2026-12-04T23:00:00Z", "intervalParametersStartTime": "2026-12-04T22:00:00Z",
                   "data": {"precipitation_amount_mean": 0, "precipitation_amount_min": 0, "precipitation_amount_max": 0}},
                  {"time": "2026-12-05T00:00:00Z", "intervalParametersStartTime": "2026-12-04T23:00:00Z",
                   "data": {"precipitation_amount_mean": 0, "precipitation_amount_min": 0, "precipitation_amount_max": 9999}}
                ]}
                """.formatted(PUBLICATION));
        var mvc = MockMvcBuilders.standaloneSetup(new WeatherPreviewController(service)).build();

        mvc.perform(get("/api/v1/weather").param("latitude", "65.32").param("longitude", "21.48"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.todayPrecipitationRange.minMm").value(0.0))
                .andExpect(jsonPath("$.todayPrecipitationRange.maxMm").value(0.0))
                .andExpect(jsonPath("$.hourly[0].precipitationRange.maxMm").value(0.0))
                .andExpect(jsonPath("$.hourly[1].precipitationRange").doesNotExist());
        server.verify();
    }

    @Test
    void failsIfProviderHasNoCurrentForecastOrIsUnavailable() {
        expectPublication(PUBLICATION);
        expectPoint(fixture);
        server.expect(requestTo(BASE_URL + "/createdtime.json")).andRespond(withServiceUnavailable());
        setTime("2026-12-04T16:01:00Z");

        assertThatThrownBy(() -> service.forecast(65.32, 21.48)).isInstanceOf(WeatherService.Unavailable.class);
        setTime("2026-12-04T16:02:00Z");
        assertThatThrownBy(() -> service.forecast(65.32, 21.48)).isInstanceOf(WeatherService.Unavailable.class);
        assertThatThrownBy(() -> service.forecast(65.32, 21.48)).isInstanceOf(WeatherService.Unavailable.class);
        assertThatThrownBy(() -> service.forecast(Double.NaN, 21.48)).isInstanceOf(IllegalArgumentException.class);
        server.verify();
    }

    @Test
    void servesWeatherPreviewUsingTheFrontendResponseShape() throws Exception {
        expectPublication(PUBLICATION);
        expectPoint(fixture);
        var mvc = MockMvcBuilders.standaloneSetup(new WeatherPreviewController(service)).build();

        mvc.perform(get("/api/v1/weather").param("latitude", "65.32").param("longitude", "21.48"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.forecastAt").value("2026-12-04T13:00:00Z"))
                .andExpect(jsonPath("$.precipitationFrom").value("2026-12-04T10:00:00Z"))
                .andExpect(jsonPath("$.hourly.length()").value(24))
                .andExpect(jsonPath("$.source").value("SMHI"));

        mvc.perform(get("/api/v1/weather").param("latitude", "91").param("longitude", "21.48"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        server.verify();
    }

    @Test
    void totalsExactly24HoursAndRejectsAnIncompleteWindow() {
        Instant from = Instant.parse("2026-12-04T11:00:00Z");
        String steps = IntStream.rangeClosed(1, 25).mapToObj(hour -> """
                {"time":"%s","intervalParametersStartTime":"%s","data":{"precipitation_amount_mean":%s}}
                """.formatted(from.plus(hour, ChronoUnit.HOURS), from.plus(hour - 1, ChronoUnit.HOURS),
                hour == 25 ? 9.0 : 0.5)).collect(Collectors.joining(","));
        expectPublication(PUBLICATION);
        expectPoint("{\"createdTime\":\"" + PUBLICATION + "\",\"timeSeries\":[" + steps + "]}");

        assertThat(service.totalPrecipitationFor24Hours(65.32, 21.48, from)).isEqualTo(12.0);
        assertThat(service.totalPrecipitationFor24Hours(65.32, 21.48, from.plus(2, ChronoUnit.HOURS))).isNull();
        server.verify();
    }

    private void setTime(String instant) {
        now = Instant.parse(instant);
    }

    private void expectPublication(String instant) {
        server.expect(requestTo(BASE_URL + "/createdtime.json"))
                .andRespond(withSuccess("{\"createdTime\":\"" + instant + "\"}", MediaType.APPLICATION_JSON));
    }

    private void expectPoint(String response) {
        server.expect(requestTo(PITEA + "?timeseries=30&parameters=air_temperature,wind_speed,precipitation_amount_mean,"
                        + "precipitation_amount_min,precipitation_amount_max,symbol_code,predominant_precipitation_type_at_surface"))
                .andRespond(withSuccess(response, MediaType.APPLICATION_JSON));
    }
}
