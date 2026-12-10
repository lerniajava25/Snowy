package se.lernia.snowy.weather;

import java.time.Instant;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonUnwrapped;

record WeatherDetails(@JsonUnwrapped WeatherForecast forecast, Instant precipitationFrom,
                      Double todayPrecipitationMm, PrecipitationRange todayPrecipitationRange, List<Hour> hourly) {

    record Hour(Instant startsAt, Instant endsAt, Double temperatureC, Double precipitationMm, PrecipitationRange precipitationRange,
                Double windSpeedMps, String description, PrecipitationType precipitationType) {
    }

    enum PrecipitationType {
        RAIN, SNOW, MIXED
    }

    record PrecipitationRange(double minMm, double maxMm) {
        PrecipitationRange plus(PrecipitationRange other) {
            return new PrecipitationRange(minMm + other.minMm, maxMm + other.maxMm);
        }
    }
}
