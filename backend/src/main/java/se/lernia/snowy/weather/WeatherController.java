package se.lernia.snowy.weather;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
class WeatherController {

    private final WeatherService weatherService;

    WeatherController(WeatherService weatherService) {
        this.weatherService = weatherService;
    }

    @GetMapping("/api/v1/weather")
    ResponseEntity<WeatherDetails> getWeather(@RequestParam double latitude, @RequestParam double longitude) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(weatherService.forecastDetails(latitude, longitude));
    }

    @ExceptionHandler(WeatherService.Unavailable.class)
    ProblemDetail unavailable() {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE,
                "Väderprognosen från SMHI är tillfälligt otillgänglig.");
        problem.setProperty("code", "SERVICE_UNAVAILABLE");
        return problem;
    }

    @ExceptionHandler(IllegalArgumentException.class)
    ProblemDetail invalidCoordinates() {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Ange giltiga koordinater.");
        problem.setProperty("code", "VALIDATION_FAILED");
        return problem;
    }
}
