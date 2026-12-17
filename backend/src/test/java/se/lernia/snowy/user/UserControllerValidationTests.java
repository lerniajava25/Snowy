package se.lernia.snowy.user;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import se.lernia.snowy.api.error.ApiExceptionHandler;
import se.lernia.snowy.api.error.ApiProblemFactory;

import java.time.Instant;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import se.lernia.snowy.api.ApiValidationExceptionHandler;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class UserControllerValidationTests {

    private MockMvc mockMvc;
    private UserService userService;

    @BeforeEach
    void setUp() {
        userService = mock(UserService.class);
        mockMvc = MockMvcBuilders.standaloneSetup(new UserController(userService))
                .setControllerAdvice(new UserRequestExceptionHandler(), new ApiValidationExceptionHandler(),
                        new ApiExceptionHandler(new ApiProblemFactory()))
                .build();
    }

    @ParameterizedTest
    @ValueSource(longs = {1L, 9007199254740991L})
    void getUserReturnsAdministrativeFieldsOnly(long id) throws Exception {
        when(userService.getUser(id)).thenReturn(new UserResponse(id, 42L, "sam@example.test",
                "Sam", "Test", Role.USER, false, Instant.EPOCH, Instant.EPOCH, null));

        mockMvc.perform(get("/api/v1/users/{id}", id))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.organizationId").value(42))
                .andExpect(jsonPath("$.email").value("sam@example.test"))
                .andExpect(jsonPath("$.firstName").value("Sam"))
                .andExpect(jsonPath("$.lastName").value("Test"))
                .andExpect(jsonPath("$.role").value("USER"))
                .andExpect(jsonPath("$.enabled").value(false))
                .andExpect(jsonPath("$.createdAt").exists())
                .andExpect(jsonPath("$.updatedAt").exists())
                .andExpect(jsonPath("$.avatarUpdatedAt").hasJsonPath())
                .andExpect(jsonPath("$.avatarUpdatedAt").isEmpty())
                .andExpect(jsonPath("$.passwordHash").doesNotHaveJsonPath())
                .andExpect(jsonPath("$.password").doesNotHaveJsonPath());
    }

    @ParameterizedTest
    @ValueSource(strings = {"abc", "0", "-1", "+1", "1.5", "9007199254740992", "9223372036854775808"})
    void getUserRejectsInvalidId(String id) throws Exception {
        mockMvc.perform(get("/api/v1/users/{id}", id))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
        verify(userService, never()).getUser(any());
    }

    @Test
    void getUserReturnsNotFoundProblem() throws Exception {
        when(userService.getUser(55L)).thenThrow(new ResponseStatusException(HttpStatus.NOT_FOUND));
        mockMvc.perform(get("/api/v1/users/55"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"))
                .andExpect(jsonPath("$.instance").value("/api/v1/users/55"));
    }

    @Test
    void invalidPageParameterReturnsValidationProblem() throws Exception {
        mockMvc.perform(get("/api/v1/users").param("page", "abc"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.instance").value("/api/v1/users"));
    }

    @Test
    void malformedCreateBodyReturnsValidationProblem() throws Exception {
        mockMvc.perform(post("/api/v1/users").contentType("application/json").content("{"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_REQUEST"))
                .andExpect(jsonPath("$.instance").value("/api/v1/users"));
    }

    @Test
    void emptyUserPatchReturnsValidationProblem() throws Exception {
        doThrow(new InvalidUserUpdateException()).when(userService).updateUser(eq(55L), any(UpdateUserRequest.class));

        mockMvc.perform(patch("/api/v1/users/55").contentType("application/json").content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.instance").value("/api/v1/users/55"));

        verify(userService).updateUser(55L, new UpdateUserRequest(null, null, null, null, null));
    }

    @Test
    void changeOwnPasswordReturnsNoContent() throws Exception {
        mockMvc.perform(put("/api/v1/users/me/password").contentType("application/json")
                        .content("{\"currentPassword\":\"current-secret\",\"newPassword\":\"new-secret\"}"))
                .andExpect(status().isNoContent())
                .andExpect(content().string(""));

        verify(userService).changeOwnPassword(new ChangeOwnPasswordRequest("current-secret", "new-secret"));
    }

    @Test
    void changeOwnPasswordRequiresBothPasswords() throws Exception {
        for (String requestBody : new String[]{"{}", "{\"currentPassword\":\"\",\"newPassword\":\"\"}"}) {
            mockMvc.perform(put("/api/v1/users/me/password").contentType("application/json")
                            .content(requestBody))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                    .andExpect(jsonPath("$.instance").value("/api/v1/users/me/password"));
        }

        verify(userService, never()).changeOwnPassword(any(ChangeOwnPasswordRequest.class));
    }

    @Test
    void incorrectCurrentPasswordReturnsDedicatedProblem() throws Exception {
        doThrow(new CurrentPasswordInvalidException()).when(userService)
                .changeOwnPassword(any(ChangeOwnPasswordRequest.class));

        mockMvc.perform(put("/api/v1/users/me/password").contentType("application/json")
                        .content("{\"currentPassword\":\"wrong\",\"newPassword\":\"new-secret\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("CURRENT_PASSWORD_INVALID"))
                .andExpect(jsonPath("$.instance").value("/api/v1/users/me/password"));
    }

    @Test
    void invalidNewPasswordReturnsExistingValidationProblem() throws Exception {
        doThrow(new InvalidPasswordException()).when(userService)
                .changeOwnPassword(any(ChangeOwnPasswordRequest.class));

        mockMvc.perform(put("/api/v1/users/me/password").contentType("application/json")
                        .content("{\"currentPassword\":\"current\",\"newPassword\":\"too-long\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }
}
