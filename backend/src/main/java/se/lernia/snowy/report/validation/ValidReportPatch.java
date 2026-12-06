package se.lernia.snowy.report.validation;

import java.lang.annotation.*;
import jakarta.validation.Constraint;
import jakarta.validation.Payload;

@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = ReportPatchValidator.class)
public @interface ValidReportPatch {
    String message() default "Ange minst ett fält att ändra.";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
}
