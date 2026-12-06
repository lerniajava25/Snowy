package se.lernia.snowy.config;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.stream.Stream;
import java.nio.file.Files;
import java.nio.file.Path;
import org.slf4j.LoggerFactory;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.*;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerAdapter;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import se.lernia.snowy.api.PageResponse;
import se.lernia.snowy.api.error.*;
import se.lernia.snowy.report.AiStatus;
import se.lernia.snowy.report.dto.*;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

// Boot's MVC slice loads the actual ApiJsonConfig and actual HTTP converters, without JPA.
@WebMvcTest
@ContextConfiguration(classes = ApiJsonConfigTests.ProbeController.class)
@Import({ApiJsonConfig.class, ApiExceptionHandler.class, ApiProblemFactory.class})
class ApiJsonConfigTests {
    @Autowired MockMvc mvc;
    @Autowired RequestMappingHandlerAdapter adapter;
    @Autowired JsonMapper bootMapper;

    private JsonMapper requestMapper() {
        return adapter.getMessageConverters().stream()
                .filter(JacksonJsonHttpMessageConverter.class::isInstance)
                .map(JacksonJsonHttpMessageConverter.class::cast)
                .map(converter -> converter.getMappersForType(CreateReportRequest.class))
                .filter(java.util.Objects::nonNull).map(mappings -> mappings.get(MediaType.APPLICATION_JSON))
                .findFirst().orElseThrow();
    }

    private JsonNode json(String text) { return bootMapper.readTree(text); }

    @Test void installsScopedMapperWithoutChangingBootOrExternalClientMapper() {
        assertThat(requestMapper()).isNotSameAs(bootMapper);
        var converter = adapter.getMessageConverters().stream()
                .filter(JacksonJsonHttpMessageConverter.class::isInstance)
                .map(JacksonJsonHttpMessageConverter.class::cast).findFirst().orElseThrow();
        assertThat(converter.getMapper()).isSameAs(bootMapper);
        assertThat(converter.getMappersForType(ProviderPayload.class)).isNullOrEmpty();
        assertThat(bootMapper.readValue("{\"version\":\"2\"}", ProviderPayload.class).version()).isEqualTo(2);
        assertThat(bootMapper.readValue("{\"version\":1,\"version\":2}", ProviderPayload.class).version()).isEqualTo(2);
        assertThatThrownBy(() -> requestMapper().readValue("{\"version\":\"2\"}", RetryAnalysisRequest.class))
                .isInstanceOf(RuntimeException.class);
    }

    record ProviderPayload(Long version) { }

    @ParameterizedTest @ValueSource(strings = {"0e4", "0e100", "0.00e6", "-0e4"})
    void acceptsExponentZeroThroughCreateAndPatch(String depth) throws Exception {
        String create = mvc.perform(post("/probe/create").contentType(MediaType.APPLICATION_JSON)
                .content("{\"latitude\":0,\"longitude\":0,\"snowDepthCm\":" + depth + "}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String patch = mvc.perform(patch("/probe/patch").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"snowDepthCm\":" + depth + "}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(json(create).get("snowDepthCm").decimalValue()).isEqualByComparingTo(BigDecimal.ZERO);
        assertThat(json(patch).get("snowDepthCm").decimalValue()).isEqualByComparingTo(BigDecimal.ZERO);
    }

    static Stream<Arguments> duplicateProperties() {
        return Stream.of(
                Arguments.of("POST", "/probe/create", "{\"latitude\":0,\"latitude\":1,\"longitude\":0,\"snowDepthCm\":0}"),
                Arguments.of("PATCH", "/probe/patch", "{\"version\":0,\"description\":null,\"description\":\"text\"}"),
                Arguments.of("PATCH", "/probe/patch", "{\"version\":0,\"latitude\":null,\"latitude\":0}"),
                Arguments.of("POST", "/probe/retry", "{\"version\":0,\"version\":0}"),
                Arguments.of("PUT", "/probe/confirm", "{\"version\":0,\"surfaceType\":\"ICE\",\"surfaceType\":\"SLUSH\"}"));
    }

    @ParameterizedTest @MethodSource("duplicateProperties")
    void rejectsDuplicatePropertiesAsInvalidRequests(String method, String path, String body) throws Exception {
        mvc.perform(request(HttpMethod.valueOf(method), path).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("status").value(400))
                .andExpect(jsonPath("code").value("INVALID_REQUEST"))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
    }

    @Test void leavesUnrelatedMvcTypesUnaffectedByDuplicateDetection() throws Exception {
        mvc.perform(post("/probe/provider").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":1,\"version\":2}"))
                .andExpect(status().isOk()).andExpect(jsonPath("version").value(2));
    }

    @ParameterizedTest
    @ValueSource(strings = {"0", "9999.99", "12.30", "1e2", "1e-2", "1.2e1", "0.00", "1.230e1", "1.234e2"})
    void acceptsValidSnowDepthThroughRealMvc(String depth) throws Exception {
        mvc.perform(post("/probe/create").contentType(MediaType.APPLICATION_JSON)
                .content("{\"latitude\":-90,\"longitude\":180,\"snowDepthCm\":" + depth + "}"))
                .andExpect(status().isOk()).andExpect(jsonPath("snowDepthCm").value(new BigDecimal(depth).doubleValue()));
    }

    @ParameterizedTest
    @ValueSource(strings = {"1.230", "1.001", "1e-3", "1.230e0", "0.000"})
    void rejectsExcessFractionalPrecisionWithoutRounding(String depth) throws Exception {
        mvc.perform(post("/probe/create").contentType(MediaType.APPLICATION_JSON)
                .content("{\"latitude\":0,\"longitude\":0,\"snowDepthCm\":" + depth + "}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("errors[0].code").value("DECIMAL_SCALE"))
                .andExpect(jsonPath("errors[0].field").value("snowDepthCm"));
        mvc.perform(patch("/probe/patch").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"snowDepthCm\":" + depth + "}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("errors[0].code").value("DECIMAL_SCALE"))
                .andExpect(jsonPath("errors[0].field").value("snowDepthCm"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"-0.01", "10000", "1e4"})
    void rejectsDepthOutsideRange(String depth) throws Exception {
        mvc.perform(post("/probe/create").contentType(MediaType.APPLICATION_JSON)
                .content("{\"latitude\":0,\"longitude\":0,\"snowDepthCm\":" + depth + "}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("errors[0].code").value("RANGE"))
                .andExpect(jsonPath("errors[0].field").value("snowDepthCm"));
    }

    @ParameterizedTest
    @CsvSource({"90.00000000000000001,0", "-90.00000000000000001,0",
            "0,180.00000000000000001", "0,-180.00000000000000001"})
    void checksExactCoordinateBoundaryBeforeDoubleRounding(String latitude, String longitude) throws Exception {
        String metadata = "\"latitude\":" + latitude + ",\"longitude\":" + longitude;
        mvc.perform(post("/probe/create").contentType(MediaType.APPLICATION_JSON)
                .content("{" + metadata + ",\"snowDepthCm\":0}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("errors[0].code").value("RANGE"));
        mvc.perform(patch("/probe/patch").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0," + metadata + "}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("errors[0].code").value("RANGE"));
    }

    @ParameterizedTest @ValueSource(strings = {"1e2147483648", "1e-2147483649"})
    void rejectsUnrepresentableExponentsAsClientErrors(String number) throws Exception {
        mvc.perform(post("/probe/retry").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":" + number + "}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/probe/create").contentType(MediaType.APPLICATION_JSON)
                .content("{\"latitude\":0,\"longitude\":0,\"snowDepthCm\":" + number + "}"))
                .andExpect(status().isBadRequest());
    }

    @Test void preservesUnicodeAndBlankDescriptionsThroughMvc() throws Exception {
        for (String description : List.of("", "   ", "\n\t", "😀".repeat(1000))) {
            String body = bootMapper.writeValueAsString(new CreateReportRequest(0.0, 0.0, BigDecimal.ZERO, description));
            String result = mvc.perform(post("/probe/create").contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
            assertThat(json(result).get("description").asString()).isEqualTo(description);
        }
        mvc.perform(post("/probe/create").contentType(MediaType.APPLICATION_JSON)
                .content(bootMapper.writeValueAsString(new CreateReportRequest(0.0, 0.0, BigDecimal.ZERO, "😀".repeat(1001)))))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("errors[0].code").value("LENGTH"));
    }

    @Test void roundTripsApprovedOpenApiExamplesAndExactResponseProperties() throws Exception {
        var schemas = json(Files.readString(Path.of("../docs/openapi.yaml"))).get("components").get("schemas");
        for (Class<?> type : List.of(CreateReportRequest.class, UpdateReportRequest.class,
                ConfirmSurfaceRequest.class, RetryAnalysisRequest.class, ReportResponse.class)) {
            var schema = schemas.get(type.getSimpleName());
            for (JsonNode example : schema.get("examples")) {
                Object value = requestMapper().readValue(example.toString(), type);
                JsonNode serialized = json(requestMapper().writeValueAsString(value));
                assertThat(serialized).isEqualTo(example);
                assertThat(serialized.propertyNames()).isSubsetOf(schema.get("properties").propertyNames());
                for (JsonNode required : schema.get("required")) {
                    assertThat(serialized.has(required.asString())).isTrue();
                }
            }
        }
    }

    static Stream<String> incorrectJson() {
        return Stream.of(
                "{\"latitude\":\"0\",\"longitude\":0,\"snowDepthCm\":1}",
                "{\"latitude\":0,\"longitude\":\"0\",\"snowDepthCm\":1}",
                "{\"latitude\":0,\"longitude\":0,\"snowDepthCm\":\"1\"}",
                "{\"latitude\":true,\"longitude\":0,\"snowDepthCm\":1}",
                "{\"latitude\":[],\"longitude\":0,\"snowDepthCm\":1}",
                "{\"latitude\":{},\"longitude\":0,\"snowDepthCm\":1}",
                "{\"latitude\":0,\"longitude\":0,\"snowDepthCm\":1,\"description\":1}",
                "{\"latitude\":0,\"longitude\":0,\"snowDepthCm\":1,\"description\":true}",
                "{\"latitude\":0,\"longitude\":0,\"snowDepthCm\":1,\"description\":{}}",
                "{\"latitude\":null,\"longitude\":0,\"snowDepthCm\":1}",
                "{\"latitude\":0,\"longitude\":null,\"snowDepthCm\":1}",
                "{\"latitude\":0,\"longitude\":0,\"snowDepthCm\":null}",
                "{\"latitude\":NaN,\"longitude\":0,\"snowDepthCm\":1}",
                "{\"latitude\":Infinity,\"longitude\":0,\"snowDepthCm\":1}",
                "{\"latitude\":1e999,\"longitude\":0,\"snowDepthCm\":1}",
                "{}", "[]", "null", "{", "{} {}", "");
    }

    @ParameterizedTest @MethodSource("incorrectJson")
    void rejectsIncorrectTypesMissingValuesAndMalformedJson(String body) throws Exception {
        mvc.perform(post("/probe/create").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest()).andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
    }

    @ParameterizedTest
    @ValueSource(strings = {"{", "{} {}", "[]", "null", "", "{\"latitude\":0,\"longitude\":0,\"snowDepthCm\":1"})
    void classifiesMalformedDocumentsAsInvalidRequests(String body) throws Exception {
        mvc.perform(post("/probe/create").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("code").value("INVALID_REQUEST"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"organizationId", "userId", "id", "imageKey", "deletedAt", "createdAt", "updatedAt",
            "aiStatus", "aiSurfaceType", "aiAnalysis", "aiModel", "aiAnalyzedAt", "surfaceType", "confirmedAt",
            "latitudePresent", "longitudePresent", "snowDepthCmPresent", "descriptionPresent", "hasDescription"})
    void rejectsMassAssignmentAndPresenceFlagManipulation(String field) throws Exception {
        mvc.perform(patch("/probe/patch").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"description\":null,\"" + field + "\":true}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("code").value("INVALID_REQUEST"));
        mvc.perform(post("/probe/create").contentType(MediaType.APPLICATION_JSON)
                .content("{\"latitude\":0,\"longitude\":0,\"snowDepthCm\":1,\"" + field + "\":true}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("code").value("INVALID_REQUEST"));
    }

    @Test void patchRoundTripPreservesOmissionAndExplicitNullWithoutFlags() throws Exception {
        String body = "{\"version\":2,\"description\":null}";
        var patch = requestMapper().readValue(body, UpdateReportRequest.class);
        assertThat(patch.hasDescription()).isTrue();
        assertThat(patch.hasLatitude()).isFalse();
        assertThat(patch.hasLongitude()).isFalse();
        assertThat(patch.hasSnowDepthCm()).isFalse();
        assertThat(json(requestMapper().writeValueAsString(patch))).isEqualTo(json(body));
        String result = mvc.perform(patch("/probe/patch").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(json(result)).isEqualTo(json(body));
    }

    @ParameterizedTest
    @ValueSource(strings = {"{\"version\":0}", "{\"version\":0,\"latitude\":null}",
            "{\"version\":0,\"longitude\":null}", "{\"version\":0,\"snowDepthCm\":null}",
            "{\"description\":null}", "{\"version\":null,\"description\":null}"})
    void enforcesPatchPresenceAndNullRules(String body) throws Exception {
        mvc.perform(patch("/probe/patch").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("code").value("VALIDATION_FAILED"));
    }

    @ParameterizedTest @ValueSource(strings = {"0", "9007199254740991", "1.0", "1e2"})
    void acceptsExactIntegerVersions(String version) throws Exception {
        mvc.perform(post("/probe/retry").contentType(MediaType.APPLICATION_JSON).content("{\"version\":" + version + "}"))
                .andExpect(status().isOk());
    }

    @ParameterizedTest
    @ValueSource(strings = {"-1", "9007199254740992", "1.1", "9223372036854775808", "1e99", "\"1\"", "true", "null", "[]"})
    void rejectsInvalidVersions(String version) throws Exception {
        mvc.perform(post("/probe/retry").contentType(MediaType.APPLICATION_JSON).content("{\"version\":" + version + "}"))
                .andExpect(status().isBadRequest());
    }

    @ParameterizedTest @ValueSource(strings = {"0", "\"ice\"", "\"INVALID\"", "null", "true", "\"0\""})
    void rejectsInvalidClassification(String surface) throws Exception {
        mvc.perform(put("/probe/confirm").contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0,\"surfaceType\":" + surface + "}"))
                .andExpect(status().isBadRequest());
    }

    @Test void serializesAllRequiredResponseFieldsIncludingNullsAndNoPersistenceInternals() throws Exception {
        JsonNode response = json(mvc.perform(get("/probe/report")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        assertThat(response.propertyNames()).containsExactlyInAnyOrder("id", "organizationId", "userId", "latitude", "longitude",
                "snowDepthCm", "description", "surfaceType", "confirmedAt", "aiStatus", "aiSurfaceType", "aiAnalysis",
                "aiModel", "aiAnalyzedAt", "createdAt", "updatedAt", "version");
        for (String field : List.of("description", "surfaceType", "confirmedAt", "aiSurfaceType", "aiAnalysis", "aiModel", "aiAnalyzedAt")) {
            assertThat(response.get(field).isNull()).isTrue();
        }
        assertThat(response.get("id").isIntegralNumber()).isTrue();
        assertThat(response.get("version").isIntegralNumber()).isTrue();
        assertThat(response.get("createdAt").asString()).isEqualTo("2026-01-01T00:00:00Z");
        JsonNode page = json(mvc.perform(get("/probe/page")).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        assertThat(page.propertyNames()).containsExactlyInAnyOrder("items", "page", "size", "totalElements", "totalPages");
        assertThat(page.get("items").isArray()).isTrue();
    }

    @Test void errorsHaveExactProblemShapeSafeMessagesAndContentType() throws Exception {
        String body = mvc.perform(post("/probe/create?token=secret").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest()).andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andExpect(jsonPath("type").value("about:blank"))
                .andExpect(jsonPath("title").value("Bad Request"))
                .andExpect(jsonPath("status").value(400))
                .andExpect(jsonPath("instance").value("/probe/create"))
                .andExpect(jsonPath("code").value("VALIDATION_FAILED"))
                .andReturn().getResponse().getContentAsString();
        JsonNode problem = json(body);
        assertThat(problem.propertyNames()).containsExactlyInAnyOrder("type", "title", "status", "detail", "instance", "code", "errors");
        assertThat(problem.get("errors").get(0).propertyNames()).containsExactlyInAnyOrder("field", "code", "message");
        assertThat(body).doesNotContain("secret", "rejectedValue", "stackTrace");
        String failure = mvc.perform(get("/probe/failure")).andExpect(status().isInternalServerError())
                .andExpect(jsonPath("code").value("INTERNAL_ERROR")).andReturn().getResponse().getContentAsString();
        assertThat(failure).doesNotContain("private/key", "SELECT", "password", "IllegalStateException");
        assertThat(json(failure).propertyNames()).containsExactlyInAnyOrder("type", "title", "status", "detail", "instance", "code");
        mvc.perform(get("/probe/invalid-response")).andExpect(status().isInternalServerError())
                .andExpect(jsonPath("code").value("INTERNAL_ERROR"));
    }

    @Test void preservesFrameworkHttpStatusesAndHeaders() throws Exception {
        mvc.perform(get("/probe/create")).andExpect(status().isMethodNotAllowed()).andExpect(header().string("Allow", "POST"))
                .andExpect(jsonPath("status").value(405)).andExpect(jsonPath("title").value("Method Not Allowed"))
                .andExpect(jsonPath("code").doesNotExist())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON));
        mvc.perform(post("/probe/create").contentType(MediaType.TEXT_PLAIN).content("text"))
                .andExpect(status().isUnsupportedMediaType()).andExpect(jsonPath("code").value("UNSUPPORTED_MEDIA_TYPE"));
        mvc.perform(get("/probe/missing")).andExpect(status().isNotFound()).andExpect(jsonPath("code").value("RESOURCE_NOT_FOUND"))
                .andExpect(jsonPath("detail").value("Resursen kunde inte hittas."));
        mvc.perform(get("/probe/parameter").param("version", "-1"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("errors[0].field").value("version"))
                .andExpect(jsonPath("errors[0].code").value("RANGE"));
        mvc.perform(get("/probe/invalid-return")).andExpect(status().isInternalServerError())
                .andExpect(jsonPath("code").value("INTERNAL_ERROR"));
        mvc.perform(get("/probe/page-overflow")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("code").value("VALIDATION_FAILED"));
    }

    @Test void preservesNestedObjectPathsInMethodValidation() throws Exception {
        mvc.perform(post("/probe/validated-object").param("version", "0").contentType(MediaType.APPLICATION_JSON)
                .content("{\"measurement\":{\"depth\":-1}}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("errors[0].field").value("measurement.depth"))
                .andExpect(jsonPath("errors[0].code").value("RANGE"));
    }

    @ParameterizedTest @ValueSource(ints = {406, 409, 502})
    void undefinedFrameworkMappingsUseSanitizedStandardProblems(int status) throws Exception {
        String body = mvc.perform(get("/probe/framework").param("status", Integer.toString(status)))
                .andExpect(status().is(status)).andExpect(jsonPath("status").value(status))
                .andExpect(jsonPath("type").value("about:blank"))
                .andExpect(jsonPath("code").doesNotExist()).andExpect(jsonPath("errors").doesNotExist())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON))
                .andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain("private/key", "password");
    }

    @Test void logsSafeCodeMetadataWithoutExceptionMessagesOrRequestData() throws Exception {
        Logger logger = (Logger) LoggerFactory.getLogger(ApiExceptionHandler.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            String body = mvc.perform(post("/probe/failure?token=query-sensitive")
                    .header("Authorization", "Bearer auth-sensitive").contentType(MediaType.APPLICATION_JSON)
                    .content("{\"password\":\"body-sensitive\"}"))
                    .andExpect(status().isInternalServerError()).andExpect(jsonPath("code").value("INTERNAL_ERROR"))
                    .andReturn().getResponse().getContentAsString();
            assertThat(appender.list).hasSize(1);
            ILoggingEvent event = appender.list.get(0);
            assertThat(event.getLevel()).isEqualTo(Level.ERROR);
            assertThat(event.getFormattedMessage()).contains("java.lang.IllegalStateException", "ProbeController.failure:");
            assertThat(event.getThrowableProxy()).isNull();
            for (String text : List.of(body, event.getFormattedMessage())) {
                assertThat(text).doesNotContain("SELECT", "password", "private/key", "cause-sensitive",
                        "query-sensitive", "auth-sensitive", "body-sensitive");
            }
        } finally {
            logger.detachAppender(appender);
            appender.stop();
        }
    }

    record Measurement(@Min(0) int depth) { }
    record ValidatedObject(@Valid Measurement measurement) { }

    @RestController
    static class ProbeController {
        @PostMapping("/probe/create") CreateReportRequest create(@Valid @RequestBody CreateReportRequest request) { return request; }
        @PatchMapping("/probe/patch") UpdateReportRequest patch(@Valid @RequestBody UpdateReportRequest request) { return request; }
        @PostMapping("/probe/retry") RetryAnalysisRequest retry(@Valid @RequestBody RetryAnalysisRequest request) { return request; }
        @PutMapping("/probe/confirm") ConfirmSurfaceRequest confirm(@Valid @RequestBody ConfirmSurfaceRequest request) { return request; }
        @GetMapping("/probe/report") ReportResponse report() {
            return new ReportResponse(1L, 2L, 3L, 0.0, 0.0, new BigDecimal("1.20"), null,
                    null, null, AiStatus.PENDING, null, null, null, null,
                    Instant.parse("2026-01-01T00:00:00Z"), Instant.parse("2026-01-01T00:00:00Z"), 0L);
        }
        @GetMapping("/probe/page") PageResponse<ReportResponse> page() { return PageResponse.of(List.of(), 0, 20, 0); }
        @GetMapping("/probe/parameter") Long parameter(@RequestParam("version") @Min(0) Long expectedVersion) { return expectedVersion; }
        @PostMapping("/probe/provider") ProviderPayload provider(@RequestBody ProviderPayload request) { return request; }
        @PostMapping("/probe/validated-object") ValidatedObject validatedObject(
                @RequestParam("version") @Min(0) Long expectedVersion, @Valid @RequestBody ValidatedObject metadata) { return metadata; }
        @GetMapping("/probe/framework") Object framework(@RequestParam int status) {
            throw new ResponseStatusException(HttpStatusCode.valueOf(status), "password private/key");
        }
        @GetMapping("/probe/invalid-return") @NotNull String invalidReturn() { return null; }
        @GetMapping("/probe/page-overflow") Object pageOverflow() { return PageResponse.of(List.of(), 0, 1, 2147483648L); }
        @RequestMapping(path = "/probe/failure", method = {RequestMethod.GET, RequestMethod.POST})
        Object failure() { throw new IllegalStateException("SELECT password private/key", new RuntimeException("cause-sensitive")); }
        @GetMapping("/probe/missing") Object missing() { throw new ResponseStatusException(HttpStatus.NOT_FOUND, "private/key"); }
        @GetMapping("/probe/invalid-response") Object invalid() {
            return new ReportResponse(0L, 2L, 3L, 0.0, 0.0, BigDecimal.ZERO, null,
                    null, null, AiStatus.PENDING, null, null, null, null, Instant.now(), Instant.now(), 0L);
        }
    }
}
