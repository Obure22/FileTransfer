package Tpu_8K31.uploadingfiles.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;


import java.util.List;

@Configuration
@EnableWebSecurity
public class WebSecurityConfig {

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http, JwtAuthFilter jwtAuthFilter) throws Exception {
        http
                .csrf(csrf -> csrf.disable())
                .cors(_ -> {})
                .authorizeHttpRequests((requests) -> requests
                        .requestMatchers("/api/login","/api/users/register","/api/share/**","/api/internal/**","/error","/healthz","/readyz").permitAll()
                        .anyRequest().authenticated()
                )
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
                .sessionManagement(session -> session
                        .sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    // CORS настраивается по Origin запроса, а не общим шаблоном:
    //  - веб-интерфейс (его Origin задан в app.cors.frontend-origin) работает с cookie;
    //  - браузерное расширение авторизуется только Bearer-токеном, поэтому его Origin
    //    получает CORS без credentials (allowCredentials=false) и без cookie.
    // Раньше chrome-extension://* и moz-extension://* разрешались с credentials=true:
    // любое установленное расширение могло ходить в API с cookie пользователя.
    @Bean
    public CorsConfigurationSource corsConfigurationSource(
            @Value("${app.cors.frontend-origin:http://localhost:3000}") String frontendOrigin) {
        return request -> {
            String origin = request.getHeader(HttpHeaders.ORIGIN);
            if (origin == null || origin.isBlank()) {
                return null;
            }
            CorsConfiguration configuration = new CorsConfiguration();
            if (origin.equals(frontendOrigin)) {
                configuration.setAllowedOrigins(List.of(origin));
                configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
                configuration.setAllowedHeaders(List.of("*"));
                configuration.setExposedHeaders(List.of("Content-Disposition", "X-Download-Throttled"));
                configuration.setAllowCredentials(true);
                configuration.setMaxAge(3600L);
                return configuration;
            }
            if (origin.startsWith("chrome-extension://") || origin.startsWith("moz-extension://")) {
                configuration.setAllowedOrigins(List.of(origin));
                configuration.setAllowedMethods(List.of("GET", "POST", "DELETE", "OPTIONS"));
                configuration.setAllowedHeaders(List.of("Authorization", "Content-Type"));
                configuration.setExposedHeaders(List.of("Content-Disposition", "X-Download-Throttled"));
                configuration.setAllowCredentials(false);
                configuration.setMaxAge(3600L);
                return configuration;
            }
            return null;
        };
    }

}
