package se.lernia.snowy.api.validation;

import java.lang.annotation.*;
import jakarta.validation.Constraint;
import jakarta.validation.Payload;

@Target({ElementType.FIELD, ElementType.PARAMETER, ElementType.RECORD_COMPONENT})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = CodePointLengthValidator.class)
public @interface CodePointLength {
    int max();
    String message() default "Texten är för lång.";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}
