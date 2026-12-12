package se.lernia.snowy.measurement.validation;

import java.lang.annotation.*;
import jakarta.validation.Constraint;
import jakarta.validation.Payload;

@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = AssignmentValidator.class)
public @interface ValidAssignment {
    String message() default "Ange en mottagare endast för en individuell förfrågan.";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}
