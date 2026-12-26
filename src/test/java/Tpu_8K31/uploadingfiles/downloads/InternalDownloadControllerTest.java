package Tpu_8K31.uploadingfiles.downloads;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class InternalDownloadControllerTest {

    private final DownloadService downloadService = mock(DownloadService.class);
    private final DownloadStatusPayload payload =
            new DownloadStatusPayload("DONE", 10L, 10L, null, null, null, null);

    @Test
    void rejectsMissingAndWrongToken() {
        InternalDownloadController controller = new InternalDownloadController(downloadService, "secret-token");

        assertEquals(HttpStatus.UNAUTHORIZED, controller.status(1L, null, payload).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, controller.status(1L, "", payload).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, controller.status(1L, "wrong-token", payload).getStatusCode());

        verifyNoInteractions(downloadService);
    }

    @Test
    void emptyConfiguredTokenRejectsEverything() {
        InternalDownloadController controller = new InternalDownloadController(downloadService, "");

        assertEquals(HttpStatus.UNAUTHORIZED, controller.status(1L, "", payload).getStatusCode());
        assertEquals(HttpStatus.UNAUTHORIZED, controller.status(1L, "anything", payload).getStatusCode());

        verifyNoInteractions(downloadService);
    }

    @Test
    void validTokenCallsService() {
        InternalDownloadController controller = new InternalDownloadController(downloadService, "secret-token");
        when(downloadService.handleStatus(1L, payload)).thenReturn(DownloadService.CallbackOutcome.OK);

        ResponseEntity<Map<String, Object>> response = controller.status(1L, "secret-token", payload);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        assertEquals(true, response.getBody().get("ok"));
    }

    @Test
    void mapsOutcomesToStatuses() {
        InternalDownloadController controller = new InternalDownloadController(downloadService, "secret-token");
        when(downloadService.handleStatus(2L, payload)).thenReturn(DownloadService.CallbackOutcome.NOT_FOUND);
        when(downloadService.handleStatus(3L, payload)).thenReturn(DownloadService.CallbackOutcome.CONFLICT);
        when(downloadService.handleStatus(4L, payload)).thenReturn(DownloadService.CallbackOutcome.BAD_REQUEST);

        assertEquals(HttpStatus.NOT_FOUND, controller.status(2L, "secret-token", payload).getStatusCode());
        assertEquals(HttpStatus.CONFLICT, controller.status(3L, "secret-token", payload).getStatusCode());
        assertEquals(HttpStatus.BAD_REQUEST, controller.status(4L, "secret-token", payload).getStatusCode());
    }
}
