import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { Camera, CameraOff, Flashlight, VideoOff, X } from 'lucide-react';
import { Alert, Button } from '@ops/ui';

export interface CameraScannerProps {
  onScan: (barcode: string) => void;
  onClose: () => void;
}

// WMS accepted barcode formats mapped to BarcodeDetector API format identifiers
export const ACCEPTED_BARCODE_DETECTOR_FORMATS = [
  'code_128',
  'ean_13',
  'upc_a',
  'upc_e',
  'itf',
  'qr_code',
  'code_39',
  'data_matrix',
];

interface DetectedBarcode {
  rawValue: string;
  format?: string;
}

interface BarcodeDetectorInstance {
  detect: (source: ImageBitmapSource) => Promise<DetectedBarcode[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: {
      new (options?: { formats?: string[] }): BarcodeDetectorInstance;
      getSupportedFormats?: () => Promise<string[]>;
    };
  }
}

export function CameraScanner({ onScan, onClose }: CameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const zxingControlsRef = useRef<IScannerControls | null>(null);
  const isScanningRef = useRef(true);
  const lastScanTimeRef = useRef(0);

  const [cameraState, setCameraState] = useState<'initializing' | 'active' | 'denied' | 'unavailable' | 'unsupported'>('initializing');
  const [decoderEngine, setDecoderEngine] = useState<'native' | 'zxing'>('native');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    isScanningRef.current = true;

    function completeScan(rawValue: string) {
      const now = Date.now();
      if (now - lastScanTimeRef.current <= 1500 || !isScanningRef.current) return;
      const raw = rawValue.trim();
      if (!raw) return;
      lastScanTimeRef.current = now;
      isScanningRef.current = false;

      if (typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(80);
        } catch {
          // ignore
        }
      }

      stopCameraTracks();
      onScan(raw);
      onClose();
    }

    async function initCamera() {
      // 1. Check browser mediaDevices & secure context support
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraState('unsupported');
        setErrorMessage('Camera access is not supported in this browser context. Please use manual entry or a hardware scanner.');
        return;
      }

      const hasBarcodeDetector = typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function';

      // 2. Request camera stream (environment / rear camera preference)
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch {
              // ignore
            }
          });
          return;
        }

        streamRef.current = stream;
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
          setTorchSupported(Boolean(caps.torch));
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {
            // Autoplay might be deferred until user interaction, but stream is attached
          });
        }

        setCameraState('active');

        if (hasBarcodeDetector) {
          setDecoderEngine('native');
          let detector: BarcodeDetectorInstance;
          try {
            let formatsToUse = ACCEPTED_BARCODE_DETECTOR_FORMATS;
            if (typeof window.BarcodeDetector?.getSupportedFormats === 'function') {
              const supported = await window.BarcodeDetector.getSupportedFormats();
              formatsToUse = ACCEPTED_BARCODE_DETECTOR_FORMATS.filter((f) => supported.includes(f));
            }
            detector = new window.BarcodeDetector!({ formats: formatsToUse });
          } catch {
            detector = new window.BarcodeDetector!();
          }

          async function scanFrame() {
            if (!isScanningRef.current) return;
            const video = videoRef.current;
            if (video && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
              try {
                const barcodes = await detector.detect(video);
                const firstBarcode = barcodes[0];
                if (firstBarcode && isScanningRef.current) {
                  completeScan(firstBarcode.rawValue);
                  return;
                }
              } catch {
                // Ignore single frame detect errors
              }
            }

            if (isScanningRef.current) {
              animFrameRef.current = requestAnimationFrame(() => {
                void scanFrame();
              });
            }
          }

          animFrameRef.current = requestAnimationFrame(() => {
            void scanFrame();
          });
        } else {
          // Cross-browser fallback (Safari, Firefox, iOS) using @zxing/browser
          setDecoderEngine('zxing');
          if (videoRef.current) {
            const reader = new BrowserMultiFormatReader();
            const controls = await reader.decodeFromStream(stream, videoRef.current, (result) => {
              if (result && isScanningRef.current) {
                completeScan(result.getText());
              }
            });
            zxingControlsRef.current = controls;
          }
        }
      } catch (err: unknown) {
        const error = err as Error;
        if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') {
          setCameraState('denied');
          setErrorMessage('Camera permission was denied. Please allow camera access in browser settings, or use manual entry.');
        } else if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
          setCameraState('unavailable');
          setErrorMessage('No camera found on this device. Please use manual entry or a hardware scanner.');
        } else {
          setCameraState('unavailable');
          setErrorMessage(error.message || 'Unable to access device camera.');
        }
      }
    }

    void initCamera();

    return () => {
      cancelled = true;
      isScanningRef.current = false;
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
      stopCameraTracks();
    };
  }, [onClose, onScan]);

  function stopCameraTracks() {
    if (zxingControlsRef.current) {
      try {
        zxingControlsRef.current.stop();
      } catch {
        // ignore
      }
      zxingControlsRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
  }

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorchOn(next);
    } catch {
      // ignore unsupported constraint
    }
  }

  function handleStop() {
    isScanningRef.current = false;
    stopCameraTracks();
    onClose();
  }

  return (
    <div className="scan-camera-container" data-testid="scan-camera-container">
      <div className="scan-camera-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <Camera size={18} aria-hidden="true" />
          <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
            Camera Scanner ({decoderEngine === 'native' ? 'Native' : 'ZXing Fallback'})
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          {torchSupported && (
            <Button
              type="button"
              variant={torchOn ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => void toggleTorch()}
              aria-label="Toggle Flashlight"
            >
              <Flashlight size={15} aria-hidden="true" />
            </Button>
          )}
          <Button
            type="button"
          variant="ghost"
          size="sm"
          onClick={handleStop}
          aria-label="Close camera scanner"
          style={{ minHeight: 36, minWidth: 36, padding: 0 }}
        >
          <X size={18} />
        </Button>
        </div>
      </div>

      {cameraState === 'active' || cameraState === 'initializing' ? (
        <div className="scan-camera-viewport">
          <video
            ref={videoRef}
            className="scan-camera-video"
            playsInline
            muted
            autoPlay
            aria-label="Camera live feed"
          />
          <div className="scan-camera-reticle" aria-hidden="true">
            <div className="scan-camera-corner top-left" />
            <div className="scan-camera-corner top-right" />
            <div className="scan-camera-corner bottom-left" />
            <div className="scan-camera-corner bottom-right" />
            <div className="scan-camera-laser" />
          </div>
          <div className="scan-camera-hint">
            Align barcode or QR code within the frame
          </div>
        </div>
      ) : null}

      {cameraState === 'denied' ? (
        <Alert tone="danger" title="Camera Permission Denied">
          {errorMessage}
        </Alert>
      ) : null}

      {cameraState === 'unavailable' ? (
        <Alert tone="danger" title="Camera Unavailable">
          {errorMessage}
        </Alert>
      ) : null}

      {cameraState === 'unsupported' ? (
        <Alert tone="info" title="Camera Barcode Detection Unsupported">
          {errorMessage}
        </Alert>
      ) : null}

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 'var(--space-2)' }}>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={handleStop}
          style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)' }}
        >
          {cameraState === 'active' ? (
            <>
              <CameraOff size={16} aria-hidden="true" />
              <span>Stop Camera</span>
            </>
          ) : (
            <>
              <VideoOff size={16} aria-hidden="true" />
              <span>Dismiss</span>
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
