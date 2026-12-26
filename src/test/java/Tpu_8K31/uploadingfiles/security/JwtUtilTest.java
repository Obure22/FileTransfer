package Tpu_8K31.uploadingfiles.security;

import io.jsonwebtoken.JwtException;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class JwtUtilTest {

    private static final String SECRET = "unit-test-secret-key-0123456789-abcdefghijklmnopqrstuvwxyz";

    @Test
    void sessionTokenIsAcceptedAsSession() {
        JwtUtil jwt = new JwtUtil(SECRET);
        String token = jwt.generateToken("alice");
        assertEquals("alice", jwt.extractUsername(token));
    }

    @Test
    void extensionTokenIsRejectedAsSessionCookie() {
        JwtUtil jwt = new JwtUtil(SECRET);
        String extensionToken = jwt.generateExtensionToken("alice");
        assertThrows(IllegalArgumentException.class, () -> jwt.extractUsername(extensionToken));
    }

    @Test
    void sessionTokenIsRejectedAsExtensionBearer() {
        JwtUtil jwt = new JwtUtil(SECRET);
        String sessionToken = jwt.generateToken("alice");
        assertThrows(IllegalArgumentException.class, () -> jwt.extractExtensionUsername(sessionToken));
    }

    @Test
    void extensionTokenIsAcceptedAsExtensionBearer() {
        JwtUtil jwt = new JwtUtil(SECRET);
        String extensionToken = jwt.generateExtensionToken("alice");
        assertEquals("alice", jwt.extractExtensionUsername(extensionToken));
    }

    @Test
    void tokenSignedWithAnotherSecretIsRejected() {
        JwtUtil issuer = new JwtUtil("another-secret-key-0123456789-abcdefghijklmnopqrstuvwxyz");
        JwtUtil verifier = new JwtUtil(SECRET);
        String foreign = issuer.generateToken("alice");
        assertThrows(JwtException.class, () -> verifier.extractUsername(foreign));
    }

    @Test
    void missingOrShortSecretFailsFast() {
        assertThrows(IllegalStateException.class, () -> new JwtUtil(null));
        assertThrows(IllegalStateException.class, () -> new JwtUtil(""));
        assertThrows(IllegalStateException.class, () -> new JwtUtil("too-short"));
    }
}
