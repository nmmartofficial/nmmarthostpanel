package in.nmmart.orders;

import static org.junit.Assert.assertTrue;

import java.nio.file.Files;
import java.nio.file.Paths;
import org.junit.Test;

public class OrdersRouteTest {
    @Test
    public void syncedConfigTargetsOrders() throws Exception {
        String config = Files.readString(Paths.get("src/main/assets/capacitor.config.json"));
        assertTrue(config.matches("(?s).*\\\"url\\\"\\s*:\\s*\\\"https://admin\\.nmmart\\.in/orders\\?mode=app\\\".*"));
    }
}
