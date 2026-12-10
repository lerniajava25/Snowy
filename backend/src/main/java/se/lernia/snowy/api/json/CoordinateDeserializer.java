package se.lernia.snowy.api.json;

import java.math.BigDecimal;
import tools.jackson.core.JsonParser;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.ValueDeserializer;
import tools.jackson.databind.exc.InvalidFormatException;

/** Check the supplied number before Double rounding can hide an out-of-range value. */
public abstract class CoordinateDeserializer extends ValueDeserializer<Double> {
    private final BigDecimal limit;

    protected CoordinateDeserializer(int limit) {
        this.limit = BigDecimal.valueOf(limit);
    }

    @Override
    public Double deserialize(JsonParser parser, DeserializationContext context) {
        if (!parser.currentToken().isNumeric()) return (Double) context.handleUnexpectedToken(Double.class, parser);
        BigDecimal value;
        try {
            value = new BigDecimal(parser.getString());
        } catch (NumberFormatException exception) {
            throw InvalidFormatException.from(parser, "RANGE", null, Double.class);
        }
        if (value.abs().compareTo(limit) > 0) {
            throw InvalidFormatException.from(parser, "RANGE", null, Double.class);
        }
        return value.doubleValue();
    }

    public static final class Latitude extends CoordinateDeserializer {
        public Latitude() { super(90); }
    }

    public static final class Longitude extends CoordinateDeserializer {
        public Longitude() { super(180); }
    }
}
