package se.lernia.snowy.api.validation;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;

public class FiniteCoordinateValidator implements ConstraintValidator<FiniteCoordinate, Double> {
    private double limit;

    @Override
    public void initialize(FiniteCoordinate constraint) {
        limit = constraint.limit();
    }

    @Override
    public boolean isValid(Double value, ConstraintValidatorContext context) {
        return value == null || Double.isFinite(value) && value >= -limit && value <= limit;
    }
}
