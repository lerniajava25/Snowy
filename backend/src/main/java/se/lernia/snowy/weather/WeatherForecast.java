package se.lernia.snowy.weather;

import java.time.Instant;

public record WeatherForecast(double latitude, double longitude, Double temperatureC, Double precipitationMmPerHour,
                              Double windSpeedMps, String description, Instant forecastAt, String source) {
}
