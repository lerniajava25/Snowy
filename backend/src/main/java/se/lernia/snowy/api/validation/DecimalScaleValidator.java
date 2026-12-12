package se.lernia.snowy.api.validation;

import java.math.BigDecimal;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

public class DecimalScaleValidator implements ConstraintValidator<DecimalScale, BigDecimal> {
    private int max;

    @Override
    public void initialize(DecimalScale constraint) {
        max = constraint.max();
    }

    @Override
    public boolean isValid(BigDecimal value, ConstraintValidatorContext context) {
        return value == null || value.scale() <= max;
    }
}
