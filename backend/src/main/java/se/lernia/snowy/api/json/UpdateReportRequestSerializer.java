package se.lernia.snowy.api.json;

import tools.jackson.core.JsonGenerator;
import tools.jackson.databind.SerializationContext;
import tools.jackson.databind.ValueSerializer;
import se.lernia.snowy.report.dto.UpdateReportRequest;

/** Preserve omission if a request is serialized in tests or by an internal consumer. */
public class UpdateReportRequestSerializer extends ValueSerializer<UpdateReportRequest> {
    @Override
    public void serialize(UpdateReportRequest value, JsonGenerator generator, SerializationContext context) {
        generator.writeStartObject();
        generator.writePOJOProperty("version", value.getVersion());
        if (value.hasLatitude()) generator.writePOJOProperty("latitude", value.getLatitude());
        if (value.hasLongitude()) generator.writePOJOProperty("longitude", value.getLongitude());
        if (value.hasSnowDepthCm()) generator.writePOJOProperty("snowDepthCm", value.getSnowDepthCm());
        if (value.hasDescription()) generator.writePOJOProperty("description", value.getDescription());
        generator.writeEndObject();
    }
}
