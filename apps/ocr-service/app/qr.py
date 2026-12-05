import cv2
import numpy as np

# Le détecteur "Aruco" (OpenCV >= 4.8) lit des QR de 4 px par module là où le
# détecteur classique décroche sous ~8 px : indispensable pour les photos.
_detectors = [cv2.QRCodeDetectorAruco(), cv2.QRCodeDetector()]


def read_qr(gray: np.ndarray, zone: float = 0.3) -> str | None:
    """QR des fiches imprimées par l'application (site + semaine), en haut de page."""
    top = gray[: int(gray.shape[0] * zone)]
    for img in (top, gray):
        for det in _detectors:
            text, points, _ = det.detectAndDecode(img)
            if points is not None and text:
                return text
    return None
