package se.lernia.snowy.api.validation;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

public class CodePointLengthValidator implements ConstraintValidator<CodePointLength, String> {
    private int max;

    @Override
    public void initialize(CodePointLength constraint) {
        max = constraint.max();
    }

    @Override
    public boolean isValid(String value, ConstraintValidatorContext context) {
        return validLength(value, max);
    }

    public static boolean validLength(String value, int max) {
        return value == null || value.codePointCount(0, value.length()) <= max;
    }
}
