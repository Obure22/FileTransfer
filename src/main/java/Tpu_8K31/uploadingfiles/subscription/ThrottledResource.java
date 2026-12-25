package Tpu_8K31.uploadingfiles.subscription;

import org.springframework.core.io.AbstractResource;
import org.springframework.core.io.Resource;

import java.io.IOException;
import java.io.InputStream;

// Обёртка Resource, отдающая содержимое через ThrottledInputStream.
// Длина и остальные атрибуты делегируются исходному ресурсу, поэтому
// Spring MVC (ResourceHttpMessageConverter) корректно проставляет Content-Length.
public class ThrottledResource extends AbstractResource {

    private final Resource delegate;
    private final long bytesPerSecond;

    public ThrottledResource(Resource delegate, long bytesPerSecond) {
        this.delegate = delegate;
        this.bytesPerSecond = bytesPerSecond;
    }

    @Override
    public String getDescription() {
        return "Throttled resource [" + delegate.getDescription() + "]";
    }

    @Override
    public InputStream getInputStream() throws IOException {
        return new ThrottledInputStream(delegate.getInputStream(), bytesPerSecond);
    }

    @Override
    public boolean exists() {
        return delegate.exists();
    }

    @Override
    public boolean isReadable() {
        return delegate.isReadable();
    }

    @Override
    public long contentLength() throws IOException {
        return delegate.contentLength();
    }

    @Override
    public long lastModified() throws IOException {
        return delegate.lastModified();
    }
}
