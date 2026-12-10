package se.lernia.snowy.report;

import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import se.lernia.snowy.security.*;
import se.lernia.snowy.support.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@IsolatedPostgresTest
@ContextConfiguration(initializers = LocalImageStorageTestInitializer.class)
@Transactional
class ReportFilterTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @MockitoBean CurrentUserProvider identities;
    private Long organization, user, colleague, foreignUser, first, second;

    @BeforeEach void setup() {
        assertThat(jdbc.queryForObject("select current_database()", String.class)).isEqualTo("snowy_report_test");
        organization = organization();
        Long foreign = organization();
        user = user(organization);
        colleague = user(organization);
        foreignUser = user(foreign);
        first = report(organization, user, 18, 59, "10", "UNKNOWN", "FAILED", false);
        second = report(organization, colleague, 19, 60, "20", "ICE", "PENDING", false);
        report(organization, user, 20, 61, "30", null, "PENDING", false);
        report(organization, user, 18, 59, "10", "UNKNOWN", "FAILED", true);
        report(foreign, foreignUser, 18, 59, "10", "UNKNOWN", "FAILED", false);
        when(identities.requireCurrentUser()).thenReturn(new CurrentUser(user, organization, Role.AGENT));
    }

    private Long organization() {
        return jdbc.queryForObject("insert into organizations (name) values ('Synthetic filters') returning id", Long.class);
    }

    private Long user(Long org) {
        return jdbc.queryForObject("""
                insert into users (organization_id, email, password_hash, first_name, last_name, role)
                values (?, ?, 'synthetic-only', 'Synthetic', 'Filters', 'USER') returning id
                """, Long.class, org, UUID.randomUUID() + "@example.invalid");
    }

    private Long report(Long org, Long author, double longitude, double latitude, String depth,
            String surface, String status, boolean deleted) {
        return jdbc.queryForObject("""
                insert into reports (organization_id, user_id, longitude, latitude, snow_depth_cm,
                    image_key, surface_type, confirmed_at, ai_surface_type, ai_status, created_at, deleted_at)
                values (?, ?, ?, ?, cast(? as numeric), 'synthetic/filter.png', ?,
                    case when cast(? as text) is null then null else timestamptz '2026-01-02T00:00:00Z' end,
                    'ICE', ?, '2026-01-02T00:00:00Z',
                    case when ? then timestamptz '2026-01-03T00:00:00Z' else null end) returning id
                """, Long.class, org, author, longitude, latitude, depth, surface, surface, status, deleted);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "bbox|18,59,19,60|2", "bbox|18,59,18,59|1", "bbox|-180,-90,180,90|3",
            "surfaceType|UNKNOWN|1", "surfaceType|ICE|1", "surfaceType|SLUSH|0",
            "aiStatus|FAILED|1", "aiStatus|PENDING|2", "aiStatus|COMPLETED|0",
            "minSnowDepthCm|20|2", "maxSnowDepthCm|20|2",
            "createdFrom|2026-01-02T00:00:00Z|3", "createdTo|2026-01-02T00:00:00Z|3",
            "createdFrom|2026-01-02T00:00:01Z|0", "createdTo|2026-01-01T23:59:59Z|0"
    })
    void individualFilters(String name, String value, int count) throws Exception {
        mvc.perform(get("/api/v1/reports").param(name, value)).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(count)).andExpect(jsonPath("$.items.length()").value(count));
    }

    @Test void combinesAllFiltersWithInclusiveBounds() throws Exception {
        mvc.perform(get("/api/v1/reports").param("bbox", "18,59,18,59").param("surfaceType", "UNKNOWN")
                .param("aiStatus", "FAILED").param("minSnowDepthCm", "10").param("maxSnowDepthCm", "10")
                .param("createdFrom", "2026-01-02T00:00:00Z").param("createdTo", "2026-01-02T00:00:00Z")
                .param("userId", user.toString())).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1)).andExpect(jsonPath("$.items[0].id").value(first));
        mvc.perform(get("/api/v1/reports").param("surfaceType", "UNKNOWN").param("aiStatus", "PENDING"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(0));
    }

    @Test void dateRangeSelectsPersistenceTimeWithInclusiveEndpoints() throws Exception {
        jdbc.update("update reports set created_at = timestamptz '2026-01-01T00:00:00Z' where id = ?", first);
        jdbc.update("update reports set created_at = timestamptz '2026-01-03T00:00:00Z' where id = ?", second);
        mvc.perform(get("/api/v1/reports").param("createdFrom", "2026-01-02T00:00:00Z")
                .param("createdTo", "2026-01-03T00:00:00Z").param("sort", "createdAt,desc"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].id").value(second));
    }

    @ParameterizedTest
    @CsvSource({"createdAt,asc", "createdAt,desc", "snowDepthCm,asc", "snowDepthCm,desc", "id,asc", "id,desc"})
    void filteredPagesHaveDeterministicOrderingAndScopedCounts(String field, String direction) throws Exception {
        Long tied = report(organization, colleague, 18, 59, "10", "UNKNOWN", "FAILED", false);
        Long[] expected = direction.equals("asc") ? new Long[] {first, tied} : new Long[] {tied, first};
        for (int page = 0; page < 3; page++) {
            var result = mvc.perform(get("/api/v1/reports").param("bbox", "18,59,18,59")
                    .param("surfaceType", "UNKNOWN").param("aiStatus", "FAILED")
                    .param("minSnowDepthCm", "10").param("maxSnowDepthCm", "10")
                    .param("sort", field + "," + direction).param("size", "1").param("page", String.valueOf(page)))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(2))
                    .andExpect(jsonPath("$.totalPages").value(2)).andExpect(jsonPath("$.page").value(page))
                    .andExpect(jsonPath("$.size").value(1));
            if (page < 2) result.andExpect(jsonPath("$.items.length()").value(1))
                    .andExpect(jsonPath("$.items[0].id").value(expected[page]));
            else result.andExpect(jsonPath("$.items").isEmpty());
        }
    }

    @ParameterizedTest @EnumSource(Role.class)
    void authorAndCountsStayWithinVisibility(Role role) throws Exception {
        when(identities.requireCurrentUser()).thenReturn(new CurrentUser(user, organization, role));
        mvc.perform(get("/api/v1/reports").param("userId", user.toString()).param("maxSnowDepthCm", "20"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(1));
        for (Long author : new Long[] {colleague, foreignUser, 9007199254740991L}) {
            var result = mvc.perform(get("/api/v1/reports").param("userId", author.toString()));
            if (role == Role.USER) result.andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
            else result.andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(author.equals(colleague) ? 1 : 0));
        }
        mvc.perform(get("/api/v1/reports").param("maxSnowDepthCm", "20").param("size", "1").param("sort", "createdAt,asc"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].id").value(first))
                .andExpect(jsonPath("$.totalElements").value(role == Role.USER ? 1 : 2))
                .andExpect(jsonPath("$.totalPages").value(role == Role.USER ? 1 : 2));
        var next = mvc.perform(get("/api/v1/reports").param("maxSnowDepthCm", "20")
                .param("size", "1").param("page", "1").param("sort", "createdAt,asc")).andExpect(status().isOk());
        if (role == Role.USER) next.andExpect(jsonPath("$.items").isEmpty());
        else next.andExpect(jsonPath("$.items[0].id").value(second));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "bbox|18,59,17,60", "bbox|18,60,19,59", "bbox|170,-10,-170,10",
            "bbox|18,59,19", "bbox|18,59,19,60,61", "bbox|18,59,19,", "bbox|NaN,0,1,1",
            "bbox|0,0,Infinity,1", "bbox|-180.00000000000001,0,1,1", "bbox|0,-91,1,1",
            "bbox|0,0,181,1", "bbox|0,0,1,91", "bbox|''",
            "surfaceType|null", "surfaceType|ice", "surfaceType|''", "aiStatus|INVALID",
            "minSnowDepthCm|-1", "maxSnowDepthCm|10000", "minSnowDepthCm|1.001",
            "maxSnowDepthCm|1.230", "minSnowDepthCm|NaN", "maxSnowDepthCm|''",
            "createdFrom|2026-01-02", "createdTo|invalid", "createdFrom|2026-01-02T00:00:00",
            "userId|0", "userId|-1", "userId|1.5", "userId|9007199254740992", "userId|''"
    })
    void rejectsInvalidFilters(String name, String value) throws Exception {
        mvc.perform(get("/api/v1/reports").param(name, value)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test void rejectsReversedRangesAndRepeatedFilters() throws Exception {
        mvc.perform(get("/api/v1/reports").param("minSnowDepthCm", "20").param("maxSnowDepthCm", "10"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        mvc.perform(get("/api/v1/reports").param("createdFrom", "2026-01-03T00:00:00Z")
                .param("createdTo", "2026-01-02T00:00:00Z")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/reports").param("surfaceType", "ICE", "UNKNOWN"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
    }
}
