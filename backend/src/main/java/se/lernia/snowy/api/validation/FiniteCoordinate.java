package se.lernia.snowy.api.validation;

import java.lang.annotation.*;
import jakarta.validation.Constraint;
import jakarta.validation.Payload;

@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = FiniteCoordinateValidator.class)
public @interface FiniteCoordinate {
    double limit();
    String message() default "Koordinaten ligger utanför tillåtet intervall.";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}
