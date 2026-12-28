package Tpu_8K31.uploadingfiles.security;

import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

class JwtAuthFilterTest {

    private static final String SECRET = "unit-test-secret-key-0123456789-abcdefghijklmnopqrstuvwxyz";

    private JwtUtil jwtUtil;
    private JwtAuthFilter filter;

    @BeforeEach
    void setUp() {
        jwtUtil = new JwtUtil(SECRET);
        filter = new JwtAuthFilter(jwtUtil);
    }

    @AfterEach
    void tearDown() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void extensionTokenInCookieDoesNotAuthenticateSiteRequests() throws Exception {
        String extensionToken = jwtUtil.generateExtensionToken("alice");
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/files/user");
        request.setCookies(new Cookie("token", extensionToken));

        filter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain());

        assertNull(SecurityContextHolder.getContext().getAuthentication());
    }

    @Test
    void sessionTokenInCookieAuthenticatesSiteRequests() throws Exception {
        String sessionToken = jwtUtil.generateToken("alice");
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/files/user");
        request.setCookies(new Cookie("token", sessionToken));

        filter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain());

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        assertNotNull(auth);
        assertEquals("alice", auth.getName());
    }

    @Test
    void extensionTokenInBearerHeaderAuthenticatesDownloadsApi() throws Exception {
        String extensionToken = jwtUtil.generateExtensionToken("alice");
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/downloads");
        request.addHeader("Authorization", "Bearer " + extensionToken);

        filter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain());

        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        assertNotNull(auth);
        assertEquals("alice", auth.getName());
    }

    @Test
    void sessionTokenInBearerHeaderIsNotAcceptedAsExtensionToken() throws Exception {
        String sessionToken = jwtUtil.generateToken("alice");
        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/downloads");
        request.addHeader("Authorization", "Bearer " + sessionToken);

        filter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain());

        assertNull(SecurityContextHolder.getContext().getAuthentication());
    }

    @Test
    void extensionTokenInBearerHeaderDoesNotAuthenticateOtherApi() throws Exception {
        String extensionToken = jwtUtil.generateExtensionToken("alice");
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/files/user");
        request.addHeader("Authorization", "Bearer " + extensionToken);

        filter.doFilter(request, new MockHttpServletResponse(), new MockFilterChain());

        assertNull(SecurityContextHolder.getContext().getAuthentication());
    }
}
