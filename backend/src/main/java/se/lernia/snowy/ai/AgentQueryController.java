package se.lernia.snowy.ai;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import se.lernia.snowy.weather.WeatherService;

@RestController
class AgentQueryController {

    private final Optional<SnowSituationService> service;
    private final Clock clock;

    AgentQueryController(Optional<SnowSituationService> service, Clock clock) {
        this.service = service;
        this.clock = clock;
    }

    @PostMapping(path = "/api/v1/agent/queries", consumes = MediaType.APPLICATION_JSON_VALUE)
    AgentQueryResponse query(@Valid @RequestBody AgentQueryRequest request) {
        String answer = service.orElseThrow(SnowSituationService.Unavailable::new).answer(request.question().strip());
        return new AgentQueryResponse(answer, List.of(), clock.instant());
    }

    @ExceptionHandler(SnowSituationService.Unavailable.class)
    ProblemDetail agentUnavailable() {
        return unavailable("AI-chatten är tillfälligt otillgänglig. Försök igen senare.");
    }

    @ExceptionHandler(WeatherService.Unavailable.class)
    ProblemDetail forecastUnavailable() {
        return unavailable("Väderprognosen från SMHI är tillfälligt otillgänglig. Försök igen senare.");
    }

    private ProblemDetail unavailable(String detail) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE, detail);
        problem.setProperty("code", "SERVICE_UNAVAILABLE");
        return problem;
    }

    record AgentQueryRequest(@NotBlank @Size(max = 500) String question) {
    }

    record AgentQueryResponse(String answer, List<Long> reportIds, Instant generatedAt) {
    }
}
