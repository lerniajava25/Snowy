package se.lernia.snowy.user;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import se.lernia.snowy.api.ApiValidationExceptionHandler;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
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
                .setControllerAdvice(new UserRequestExceptionHandler(), new ApiValidationExceptionHandler())
                .build();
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
