package se.lernia.snowy.api.json;

import java.math.BigDecimal;
import tools.jackson.core.JsonParser;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.ValueDeserializer;
import tools.jackson.databind.exc.InvalidFormatException;

/** JSON Schema integers include integral exponent/decimal notation; never truncate a fraction. */
public class ExactLongDeserializer extends ValueDeserializer<Long> {
    @Override
    public Long deserialize(JsonParser parser, DeserializationContext context) {
        if (!parser.currentToken().isNumeric()) return (Long) context.handleUnexpectedToken(Long.class, parser);
        try {
            return new BigDecimal(parser.getString()).longValueExact();
        } catch (ArithmeticException | NumberFormatException exception) {
            throw InvalidFormatException.from(parser, "RANGE", null, Long.class);
        }
    }
}
