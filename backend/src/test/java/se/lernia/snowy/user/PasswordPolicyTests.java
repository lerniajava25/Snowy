package se.lernia.snowy.user;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

class PasswordPolicyTests {

    @ParameterizedTest
    @ValueSource(strings = {"1234567", "åäöåäöå", "abcdef😀", "😀😀😀😀"})
    void minimumAppliesOnlyToNewPasswords(String password) {
        assertDoesNotThrow(() -> PasswordPolicy.validate(password));
        assertThrows(InvalidPasswordException.class, () -> PasswordPolicy.validateNewPassword(password));
    }

    @ParameterizedTest
    @ValueSource(strings = {"abcdefgh", "åäöÅÄÖåä", "abcdefg😀", " abcdef ", "abcdefa\u030A"})
    void acceptsEightCodePointsWithoutTrimmingOrNormalizing(String password) {
        assertDoesNotThrow(() -> PasswordPolicy.validateNewPassword(password));
    }

    @Test
    void bcryptLimitCountsUtf8Bytes() {
        for (String password : new String[]{"a".repeat(72), "å".repeat(36), "😀".repeat(18)}) {
            assertDoesNotThrow(() -> PasswordPolicy.validateNewPassword(password));
            assertThrows(InvalidPasswordException.class, () -> PasswordPolicy.validateNewPassword(password + "a"));
        }
    }
}
