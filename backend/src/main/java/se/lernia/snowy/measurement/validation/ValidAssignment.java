package se.lernia.snowy.measurement.validation;

import java.lang.annotation.*;
import jakarta.validation.Constraint;
import jakarta.validation.Payload;

@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = AssignmentValidator.class)
public @interface ValidAssignment {
    String message() default "Nya förfrågningar ska vara gemensamma utan vald mottagare.";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}
