package se.lernia.snowy.report.validation;

import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import se.lernia.snowy.report.dto.UpdateReportRequest;

public class ReportPatchValidator implements ConstraintValidator<ValidReportPatch, UpdateReportRequest> {
    @Override
    public boolean isValid(UpdateReportRequest request, ConstraintValidatorContext context) {
        if (request == null) return true;
        boolean hasField = request.hasLatitude() || request.hasLongitude()
                || request.hasSnowDepthCm() || request.hasDescription();
        if (!hasField) return false;
        context.disableDefaultConstraintViolation();
        boolean valid = true;
        if (request.hasLatitude() && request.getLatitude() == null) {
            required(context, "latitude");
            valid = false;
        }
        if (request.hasLongitude() && request.getLongitude() == null) {
            required(context, "longitude");
            valid = false;
        }
        if (request.hasSnowDepthCm() && request.getSnowDepthCm() == null) {
            required(context, "snowDepthCm");
            valid = false;
        }
        return valid;
    }

    private void required(ConstraintValidatorContext context, String field) {
        context.buildConstraintViolationWithTemplate("Fältet får inte vara null.")
                .addPropertyNode(field).addConstraintViolation();
    }
}
