package se.lernia.snowy.ai;

import java.util.Objects;
import se.lernia.snowy.report.SurfaceType;

/** Provider-independent result. D2 supplies the authoritative completion timestamp. */
public record ImageAnalysisResult(
        SurfaceType surfaceType,
        String analysis,
        String model
) {
    public ImageAnalysisResult {
        Objects.requireNonNull(surfaceType, "surfaceType");
        if (model != null && model.codePointCount(0, model.length()) > 100) {
            throw new IllegalArgumentException("Model exceeds contract length");
        }
    }

    public ImageAnalysisResult(SurfaceType aiSurfaceType, String aiAnalysis) {
        this(aiSurfaceType, aiAnalysis, null);
    }

    public SurfaceType aiSurfaceType() {
        return surfaceType;
    }

    public String aiAnalysis() {
        return analysis;
    }
}