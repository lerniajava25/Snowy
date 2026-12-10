package se.lernia.snowy.weather;

import java.time.Instant;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import static org.assertj.core.api.Assertions.assertThat;

@EnabledIfEnvironmentVariable(named = "SNOWY_TEST_SMHI", matches = "true")
class SmhiWeatherTests {

    @Test
    void fetchesLiveForecastForPitea() {
        Instant startedAt = Instant.now();
        WeatherForecast forecast = new WeatherService().forecast(65.32, 21.48);

        assertThat(forecast.source()).isEqualTo("SMHI");
        assertThat(forecast.forecastAt()).isAfterOrEqualTo(startedAt);
        assertThat(forecast.temperatureC()).isNotNull();
        System.out.println("SMHI-prognos för Piteå\n" + forecast);
    }
}
