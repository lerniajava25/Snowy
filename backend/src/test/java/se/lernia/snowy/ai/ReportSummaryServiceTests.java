package se.lernia.snowy.ai;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.client.ChatClient;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.api.PageResponse;
import se.lernia.snowy.organization.Organization;
import se.lernia.snowy.report.AiStatus;
import se.lernia.snowy.report.ReportFilters;
import se.lernia.snowy.report.ReportService;
import se.lernia.snowy.report.SurfaceType;
import se.lernia.snowy.report.dto.ReportResponse;
import se.lernia.snowy.security.CurrentUser;
import se.lernia.snowy.user.Role;
import se.lernia.snowy.user.User;
import se.lernia.snowy.user.UserRepository;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class ReportSummaryServiceTests {

    private static final Instant NOW = Instant.parse("2026-12-14T12:00:00Z");
    private static final ReportFilters FILTERS = new ReportFilters(null, null, null, null, null,
            NOW.minus(Duration.ofHours(24)), NOW, null);
    private final ReportService reports = mock(ReportService.class);
    private final UserRepository users = mock(UserRepository.class);
    private final User actor = mock(User.class);

    @BeforeEach
    void setUpActiveAgent() {
        var organization = mock(Organization.class);
        when(organization.getId()).thenReturn(2L);
        when(organization.isEnabled()).thenReturn(true);
        when(actor.getOrganization()).thenReturn(organization);
        when(actor.isEnabled()).thenReturn(true);
        when(actor.getRole()).thenReturn(Role.AGENT);
        when(users.findWithOrganizationById(1L)).thenReturn(Optional.of(actor));
    }

    @Test
    void includesReportsWithoutCommentsAndCalculatesMeasuredSnowDepthInJava() {
        var sources = List.of(report(30L, 2L, "12", "Drivor vid infarten."), report(31L, 2L, "5", null));
        when(reports.list(0, 20, "createdAt,desc", FILTERS)).thenReturn(PageResponse.of(sources, 0, 20, 2));
        var summary = service(prompt -> {
            assertThat(prompt.getUserMessage().getText()).contains("Drivor vid infarten.", "\"measuredSnowDepthCm\":5",
                    "\"confirmedSurface\":\"PACKED_SNOW\"", "\"reportedAt\"", "\"latitude\":65.31")
                    .doesNotContain("organizationId", "userId", "aiAnalysis", "imageKey");
            return textSummary();
        }).summarize(NOW);

        assertThat(summary.answer()).contains("2 rapporter", "8,5 cm", "Rapporterna beskriver packad snö.");
        assertThat(summary.reportIds()).containsExactly(30L, 31L);
    }

    @Test
    void startsTodaysSummaryAtSwedishMidnightAndShowsTheLatestReportTime() {
        var today = new ReportFilters(null, null, null, null, null,
                Instant.parse("2026-12-13T23:00:00Z"), NOW, null);
        var source = report(30L, 2L, "12", null);
        when(reports.list(0, 20, "createdAt,desc", today)).thenReturn(PageResponse.of(List.of(source), 0, 20, 1));

        var summary = service(prompt -> textSummary()).summarizeToday(NOW);

        assertThat(summary.answer()).contains("12 cm, baserat på en rapport från i dag", "14 december kl. 12:59");
        assertThat(summary.reportIds()).containsExactly(30L);
    }

    @Test
    void discardsSummaryIfAReportDisappearsBeforeTheResponse() {
        var source = report(30L, 2L, "12", null);
        when(reports.list(0, 20, "createdAt,desc", FILTERS))
                .thenReturn(PageResponse.of(List.of(source), 0, 20, 1))
                .thenReturn(PageResponse.of(List.of(), 0, 20, 0));

        var summary = service(prompt -> textSummary()).summarize(NOW);

        assertThat(summary.answer()).contains("Rapporterna ändrades");
        assertThat(summary.reportIds()).isEmpty();
    }

    @Test
    void rejectsForeignDataEvenIfItIsReturnedByTheReportService() {
        ChatModel model = mock(ChatModel.class);
        when(reports.list(0, 20, "createdAt,desc", FILTERS))
                .thenReturn(PageResponse.of(List.of(report(30L, 3L, "12", null)), 0, 20, 1));

        assertThatThrownBy(() -> service(model).summarize(NOW))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        exception -> assertThat(exception.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
        verifyNoInteractions(model);
    }

    @Test
    void rejectsAccountDowngradeDuringGeneration() {
        when(actor.getRole()).thenReturn(Role.AGENT, Role.USER);
        when(reports.list(0, 20, "createdAt,desc", FILTERS))
                .thenReturn(PageResponse.of(List.of(report(30L, 2L, "12", null)), 0, 20, 1));

        assertThatThrownBy(() -> service(prompt -> textSummary()).summarize(NOW))
                .isInstanceOfSatisfying(ResponseStatusException.class,
                        exception -> assertThat(exception.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test
    void answersWithoutCallingGeminiWhenThereAreNoReports() {
        ChatModel model = mock(ChatModel.class);
        when(reports.list(0, 20, "createdAt,desc", FILTERS)).thenReturn(PageResponse.of(List.of(), 0, 20, 0));

        assertThat(service(model).summarize(NOW).answer()).contains("inga rapporter");
        verifyNoInteractions(model);
    }

    private ReportSummaryService service(ChatModel model) {
        return new ReportSummaryService(reports, () -> new CurrentUser(1L, 2L, Role.AGENT), users,
                ChatClient.builder(model), JsonMapper.builder().build());
    }

    private static ChatResponse textSummary() {
        return new ChatResponse(List.of(new Generation(new AssistantMessage("Rapporterna beskriver packad snö."))));
    }

    private static ReportResponse report(long id, long org, String depth, String description) {
        return new ReportResponse(id, org, 5L, 65.31, 21.39, new BigDecimal(depth), description,
                SurfaceType.PACKED_SNOW, NOW, AiStatus.PENDING, null, null, null, null,
                NOW.minusSeconds(60), NOW, 1L);
    }
}
