package se.lernia.snowy.api.json;

import java.math.BigDecimal;
import tools.jackson.core.JsonParser;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.ValueDeserializer;
import tools.jackson.databind.exc.InvalidFormatException;

public class SnowDepthDeserializer extends ValueDeserializer<BigDecimal> {
    @Override
    public BigDecimal deserialize(JsonParser parser, DeserializationContext context) {
        if (!parser.currentToken().isNumeric()) {
            return (BigDecimal) context.handleUnexpectedToken(BigDecimal.class, parser);
        }
        String text = parser.getString();
        BigDecimal value;
        try {
            value = new BigDecimal(text);
        } catch (NumberFormatException exception) {
            throw InvalidFormatException.from(parser, "RANGE", null, BigDecimal.class);
        }
        // BigDecimal preserves supplied trailing zeros and applies the exponent without rounding:
        // 1.230 has scale 3, 1.230e1 is 12.30 (scale 2), and 1e-3 has scale 3.
        if (value.scale() > 2) {
            throw InvalidFormatException.from(parser, "DECIMAL_SCALE", null, BigDecimal.class);
        }
        return value;
    }
}
