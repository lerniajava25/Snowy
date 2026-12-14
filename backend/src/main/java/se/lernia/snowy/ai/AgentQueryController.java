package se.lernia.snowy.ai;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import se.lernia.snowy.api.error.ApiErrorCode;
import se.lernia.snowy.api.error.ApiProblemFactory;
import se.lernia.snowy.weather.WeatherService;

@RestController
class AgentQueryController {

    private final Optional<SnowSituationService> service;
    private final Clock clock;
    private final ApiProblemFactory problems;

    AgentQueryController(Optional<SnowSituationService> service, Clock clock, ApiProblemFactory problems) {
        this.service = service;
        this.clock = clock;
        this.problems = problems;
    }

    @PostMapping(path = "/api/v1/agent/queries", consumes = MediaType.APPLICATION_JSON_VALUE)
    AgentQueryResponse query(@Valid @RequestBody AgentQueryRequest request) {
        String answer = service.orElseThrow(SnowSituationService.Unavailable::new).answer(request.question().strip());
        return new AgentQueryResponse(answer, List.of(), clock.instant());
    }

    @ExceptionHandler(SnowSituationService.Unavailable.class)
    ProblemDetail agentUnavailable(HttpServletRequest request) {
        return unavailable(request, "AI-chatten är tillfälligt otillgänglig. Försök igen senare.");
    }

    @ExceptionHandler(WeatherService.Unavailable.class)
    ProblemDetail forecastUnavailable(HttpServletRequest request) {
        return unavailable(request, "Väderprognosen från SMHI är tillfälligt otillgänglig. Försök igen senare.");
    }

    private ProblemDetail unavailable(HttpServletRequest request, String detail) {
        ProblemDetail problem = problems.create(ApiErrorCode.SERVICE_UNAVAILABLE, request.getRequestURI());
        problem.setDetail(detail);
        return problem;
    }

    record AgentQueryRequest(@NotBlank @Size(max = 500) String question) {
    }

    record AgentQueryResponse(String answer, List<Long> reportIds, Instant generatedAt) {
    }
}
