package se.lernia.snowy.measurement.validation;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import se.lernia.snowy.measurement.AssignmentType;
import se.lernia.snowy.measurement.dto.CreateMeasurementRequest;

public class AssignmentValidator implements ConstraintValidator<ValidAssignment, CreateMeasurementRequest> {
    @Override
    public boolean isValid(CreateMeasurementRequest request, ConstraintValidatorContext context) {
        if (request == null || request.assignmentType() == null) return true;
        boolean valid = request.assignmentType() == AssignmentType.BROADCAST && request.assignedTo() == null;
        if (!valid) {
            context.disableDefaultConstraintViolation();
            context.buildConstraintViolationWithTemplate(context.getDefaultConstraintMessageTemplate())
                    .addPropertyNode(request.assignmentType() != AssignmentType.BROADCAST ? "assignmentType" : "assignedTo")
                    .addConstraintViolation();
        }
        return valid;
    }
}
