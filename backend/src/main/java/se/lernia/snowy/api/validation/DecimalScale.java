package se.lernia.snowy.api.validation;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import jakarta.validation.Constraint;
import jakarta.validation.Payload;

@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = DecimalScaleValidator.class)
public @interface DecimalScale {
    int max();
    String message() default "Värdet har för många decimaler.";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}
