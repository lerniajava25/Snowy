package se.lernia.snowy;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import se.lernia.snowy.support.IsolatedPostgresTest;
import se.lernia.snowy.support.LocalImageStorageTestInitializer;
import org.springframework.test.context.ContextConfiguration;

@SpringBootTest
@IsolatedPostgresTest
@ContextConfiguration(initializers = LocalImageStorageTestInitializer.class)
class SnowyApplicationTests {

	@Test
	void contextLoads() {
	}

}
