package se.lernia.snowy.config;

import java.math.BigDecimal;
import java.util.List;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverters;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.cfg.CoercionAction;
import tools.jackson.databind.cfg.CoercionInputShape;
import tools.jackson.databind.module.SimpleModule;
import tools.jackson.databind.type.LogicalType;
import tools.jackson.core.StreamReadFeature;
import se.lernia.snowy.api.json.*;
import se.lernia.snowy.report.dto.*;

@Configuration(proxyBeanMethods = false)
public class ApiJsonConfig implements WebMvcConfigurer {
    @Override
    public void configureMessageConverters(HttpMessageConverters.ServerBuilder builder) {
        builder.configureMessageConverters(converter -> {
            if (converter instanceof JacksonJsonHttpMessageConverter json) {
                var module = new SimpleModule("report-request-json");
                module.addDeserializer(BigDecimal.class, new SnowDepthDeserializer());
                module.addDeserializer(Long.class, new ExactLongDeserializer());
                module.addSerializer(UpdateReportRequest.class, new UpdateReportRequestSerializer());
                var strict = json.getMapper().rebuild()
                        .addModule(module)
                        .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
                        .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES,
                                DeserializationFeature.FAIL_ON_IGNORED_PROPERTIES,
                                DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                        .disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
                        .withCoercionConfig(LogicalType.Enum, config -> {
                            config.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail);
                            config.setCoercion(CoercionInputShape.Float, CoercionAction.Fail);
                        })
                        .withCoercionConfig(LogicalType.Textual, config -> {
                            config.setCoercion(CoercionInputShape.Integer, CoercionAction.Fail);
                            config.setCoercion(CoercionInputShape.Float, CoercionAction.Fail);
                            config.setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail);
                        }).build();
                // This copy belongs only to MVC and only to these API types. The Boot mapper
                // and outbound provider clients retain their original configuration.
                for (Class<?> type : List.of(CreateReportRequest.class, UpdateReportRequest.class,
                        ConfirmSurfaceRequest.class, RetryAnalysisRequest.class,
                        se.lernia.snowy.measurement.dto.CreateMeasurementRequest.class)) {
                    json.registerMappersForType(type, mappings -> mappings.put(MediaType.APPLICATION_JSON, strict));
                }
            }
        });
    }
}
