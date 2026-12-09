package se.lernia.snowy.image;

import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayInputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import se.lernia.snowy.config.ImageStorageConfig;
import software.amazon.awssdk.services.s3.S3Client;
import static org.assertj.core.api.Assertions.*;

class S3ImageStorageHttpTests {
    @TempDir Path root;

    @Test void realClientSendsConditionalSignedPutAndPreservesObjectOnCollision() throws Exception {
        String key = "00000000-0000-4000-8000-000000000000.png";
        byte[] original = ImageTestFixtures.png(2, 3);
        AtomicReference<byte[]> stored = new AtomicReference<>();
        AtomicReference<String> condition = new AtomicReference<>();
        AtomicReference<String> authorization = new AtomicReference<>();
        AtomicReference<String> contentType = new AtomicReference<>();
        AtomicReference<String> acl = new AtomicReference<>();
        AtomicInteger puts = new AtomicInteger(), deletes = new AtomicInteger();
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/images/" + key, exchange -> {
            try (exchange) {
                switch (exchange.getRequestMethod()) {
                    case "PUT" -> {
                        puts.incrementAndGet();
                        condition.set(exchange.getRequestHeaders().getFirst("If-None-Match"));
                        authorization.set(exchange.getRequestHeaders().getFirst("Authorization"));
                        contentType.set(exchange.getRequestHeaders().getFirst("Content-Type"));
                        acl.set(exchange.getRequestHeaders().getFirst("x-amz-acl"));
                        byte[] bytes = exchange.getRequestBody().readAllBytes();
                        if (stored.get() != null && "*".equals(condition.get())) {
                            byte[] error = "<Error><Code>PreconditionFailed</Code></Error>".getBytes(StandardCharsets.UTF_8);
                            exchange.getResponseHeaders().set("Content-Type", "application/xml");
                            exchange.sendResponseHeaders(412, error.length);
                            exchange.getResponseBody().write(error);
                        } else {
                            stored.set(bytes);
                            exchange.sendResponseHeaders(200, -1);
                        }
                    }
                    case "GET" -> {
                        exchange.sendResponseHeaders(200, stored.get().length);
                        exchange.getResponseBody().write(stored.get());
                    }
                    case "DELETE" -> {
                        deletes.incrementAndGet(); stored.set(null);
                        exchange.sendResponseHeaders(204, -1);
                    }
                    default -> exchange.sendResponseHeaders(405, -1);
                }
            }
        });
        server.start();
        try {
            new ApplicationContextRunner().withUserConfiguration(ImageStorageConfig.class)
                    .withPropertyValues("app.image-storage.provider=s3", "app.image-storage.max-concurrent=1",
                            "app.image-storage.temp-directory=" + root.resolve("temp"),
                            "app.image-storage.s3.endpoint=http://127.0.0.1:" + server.getAddress().getPort(),
                            "app.image-storage.s3.region=garage", "app.image-storage.s3.bucket=images",
                            "app.image-storage.s3.access-key=test-access", "app.image-storage.s3.secret-key=test-secret")
                    .run(context -> {
                        assertThat(context).hasNotFailed();
                        var storage = new S3ImageStorageService(context.getBean(S3Client.class), "images", format -> key);
                        var validator = context.getBean(ImageValidator.class);
                        try (var image = validator.validate(new ByteArrayInputStream(original), "image/png")) {
                            storage.store(image);
                            assertThat(condition.get()).isEqualTo("*");
                            assertThat(authorization.get()).contains("Credential=test-access/", "/garage/s3/aws4_request");
                            assertThat(contentType.get()).isEqualTo("image/png");
                            assertThat(acl.get()).isNull();
                            assertThat(stored.get()).isEqualTo(original);
                        }
                        try (var image = validator.validate(new ByteArrayInputStream(ImageTestFixtures.png(3, 4)), "image/png")) {
                            assertThatThrownBy(() -> storage.store(image)).isInstanceOf(ImageStorageException.class);
                        }
                        assertThat(puts).hasValue(2);
                        assertThat(deletes).hasValue(0);
                        assertThat(stored.get()).isEqualTo(original);
                        try (var content = storage.open(key)) {
                            assertThat(content.stream().readAllBytes()).isEqualTo(original);
                        }
                        storage.delete(key); storage.delete(key);
                        assertThat(deletes).hasValue(2);
                        assertThat(stored.get()).isNull();
                    });
        } finally { server.stop(0); }
    }
}
