/**
 * USBSIDWizard — Setup wizard for USB-SID-Pico hardware.
 *
 * Automatically shown when a USB-SID-Pico device is detected via WebUSB.
 * Guides the user through: pair → connect → set jsSID engine → play.
 *
 * Can also be opened manually from Settings.
 */

import React, { useState, useCallback, useEffect } from 'react';
import { X, Usb, Check, ChevronRight, Zap, Volume2, AlertTriangle } from 'lucide-react';
import { useUIStore } from '@stores/useUIStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { SID_ENGINES } from '@engine/deepsid/DeepSIDEngineManager';
import { notify } from '@stores/useNotificationStore';
import { useModalClose } from '@hooks/useDialogKeyboard';

import { Button } from '../ui/Button';
import { getUSBTransportKind, isUSBTransportSupported, type USBTransportKind } from '@lib/sid/USBSIDPico';

type WizardTransport = USBTransportKind | 'asid';

const TRANSPORT_CHOICES: { id: WizardTransport; label: string; hint: string }[] = [
  { id: 'webusb', label: 'WebUSB', hint: 'Chromium browsers' },
  { id: 'webserial', label: 'Web Serial', hint: 'Chromium, Firefox 151 and later' },
  { id: 'asid', label: 'ASID over MIDI', hint: 'Board in ASID mode, any Web MIDI browser' },
];
type WizardStep = 'detect' | 'connect' | 'engine' | 'done';

export const USBSIDWizard: React.FC = () => {
  const modalOpen = useUIStore(s => s.modalOpen);
  const closeModal = useUIStore(s => s.closeModal);
  const isOpen = modalOpen === 'usb-sid-wizard';
  useModalClose({ isOpen, onClose: () => closeModal() });

  const sidEngine = useSettingsStore(s => s.sidEngine);
  const setSidEngine = useSettingsStore(s => s.setSidEngine);
  const sidHwMode = useSettingsStore(s => s.sidHardwareMode);
  const setSidHardwareMode = useSettingsStore(s => s.setSidHardwareMode);

  const [step, setStep] = useState<WizardStep>('detect');
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [firmware, setFirmware] = useState<string | null>(null);
  const [chips, setChips] = useState<Array<{ slot: number; detected: boolean; type?: string }> | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Reset state when wizard opens
  useEffect(() => {
    if (isOpen) {
      setError(null);
      setConnecting(false);
      // If already connected, skip to engine step
      if (sidHwMode === 'webusb') {
        import('@lib/sid/SIDHardwareManager').then(({ getSIDHardwareManager }) => {
          const mgr = getSIDHardwareManager();
          const st = mgr.getStatus();
          if (st.connected) {
            setConnected(true);
            setDeviceName(st.deviceName);
            setFirmware(st.firmwareVersion ?? null);
            setChips(st.detectedChips ?? null);
            setStep('engine');
          } else {
            setStep('detect');
          }
        });
      } else {
        setStep('detect');
        setConnected(false);
        setDeviceName(null);
        setFirmware(null);
        setChips(null);
        setNeedsPairing(false);
        setCheckingPaired(false);
      }
    }
  }, [isOpen, sidHwMode]);

  // Try to auto-connect to already-paired device (no browser picker needed)
  const [needsPairing, setNeedsPairing] = useState(false);
  const [checkingPaired, setCheckingPaired] = useState(false);
  const [transport, setTransport] = useState<WizardTransport>(() => getUSBTransportKind());

  const tryAutoConnect = useCallback(async () => {
    setCheckingPaired(true);
    setError(null);
    try {
      const { getSIDHardwareManager } = await import('@lib/sid/SIDHardwareManager');
      const mgr = getSIDHardwareManager();
      // Try reconnect first — uses getDevices() which needs no picker
      const ok = await mgr.setMode('webusb');
      if (ok) {
        setConnected(true);
        setSidHardwareMode('webusb');
        const st = mgr.getStatus();
        setDeviceName(st.deviceName);
        setFirmware(st.firmwareVersion ?? null);
        setChips(st.detectedChips ?? null);
        setStep('engine');
      } else {
        // Device not previously paired — need the browser picker
        setNeedsPairing(true);
      }
    } catch {
      setNeedsPairing(true);
    } finally {
      setCheckingPaired(false);
    }
  }, [setSidHardwareMode]);

  // Auto-try on entering connect step
  useEffect(() => {
    if (step === 'connect' && !connected && !needsPairing && !checkingPaired) {
      tryAutoConnect();
    }
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleConnect = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      const { getSIDHardwareManager } = await import('@lib/sid/SIDHardwareManager');
      const mgr = getSIDHardwareManager();
      const ok = transport === 'asid' ? await mgr.setMode('asid') : await mgr.connectWebUSB(transport);
      if (ok) {
        setConnected(true);
        setSidHardwareMode(transport === 'asid' ? 'asid' : 'webusb');
        const st = mgr.getStatus();
        setDeviceName(st.deviceName);
        setFirmware(st.firmwareVersion ?? null);
        setChips(st.detectedChips ?? null);
        setStep('engine');
      } else {
        setError('Connection cancelled. Click the button to try again.');
      }
    } catch (err: any) {
      setError(err?.message || 'Connection failed');
    } finally {
      setConnecting(false);
    }
  }, [setSidHardwareMode, transport]);

  const handleSetEngine = useCallback(() => {
    if (sidEngine !== 'jssid') {
      setSidEngine('jssid');
      notify.success('SID engine set to jsSID (hardware compatible)');
    }
    setStep('done');
  }, [sidEngine, setSidEngine]);

  const handleFinish = useCallback(() => {
    closeModal();
    notify.success('USB-SID-Pico ready! Load a .sid file and press play.');
  }, [closeModal]);

  const handleClose = useCallback(() => {
    closeModal();
  }, [closeModal]);

  if (!isOpen) return null;

  const overlayClass = 'fixed inset-0 z-[99990] flex items-center justify-center bg-dark-bg/70 backdrop-blur-sm';
  const panelClass = 'bg-dark-bg border border-dark-border rounded-xl shadow-2xl w-full max-w-[90vw] md:max-w-[440px] max-h-[85vh] overflow-hidden';

  return (
    <div className={overlayClass} onClick={handleClose}>
      <div className={panelClass} onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-dark-border bg-dark-bgSecondary/50">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-accent-success/20 flex items-center justify-center">
              <Usb className="w-4 h-4 text-accent-success" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-text-primary">USB-SID-Pico Setup</h2>
              <p className="text-[10px] text-text-muted">Real SID chip hardware output</p>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={handleClose} className="text-text-muted hover:text-text-primary transition-colors p-1">
            <X size={16} />
          </Button>
        </div>

        {/* Step indicator */}
        <div className="flex items-center gap-2 px-5 py-3 border-b border-dark-border/50 bg-dark-bgSecondary/30">
          {(['detect', 'connect', 'engine', 'done'] as WizardStep[]).map((s, i) => {
            const labels = ['Detect', 'Connect', 'Engine', 'Ready'];
            const isCurrent = s === step;
            const isPast = ['detect', 'connect', 'engine', 'done'].indexOf(step) > i;
            return (
              <React.Fragment key={s}>
                {i > 0 && <div className={`flex-1 h-px ${isPast ? 'bg-accent-success' : 'bg-dark-border'}`} />}
                <div className={`flex items-center gap-1.5 ${isCurrent ? 'text-text-primary' : isPast ? 'text-accent-success' : 'text-text-muted/50'}`}>
                  <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[9px] font-bold border ${
                    isPast ? 'bg-accent-success/20 border-accent-success text-accent-success' :
                    isCurrent ? 'bg-accent-primary/20 border-accent-primary text-accent-primary' :
                    'border-dark-border text-text-muted/40'
                  }`}>
                    {isPast ? <Check size={10} /> : i + 1}
                  </div>
                  <span className="text-[10px] font-medium">{labels[i]}</span>
                </div>
              </React.Fragment>
            );
          })}
        </div>

        {/* Content */}
        <div className="px-5 py-5 space-y-4">

          {/* Step 1: Detect */}
          {step === 'detect' && (
            <>
              <div className="text-center space-y-3">
                <div className="w-16 h-16 rounded-full bg-accent-primary/10 border border-accent-primary/30 flex items-center justify-center mx-auto">
                  <Usb className="w-8 h-8 text-accent-primary" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-text-primary">USB-SID-Pico Detected</h3>
                  <p className="text-xs text-text-muted mt-1">
                    A USB-SID-Pico device is connected to your computer.
                    This device lets you play SID music through real MOS 6581/8580 chips.
                  </p>
                </div>
              </div>

              <div className="bg-dark-bgSecondary/50 border border-dark-border/50 rounded-lg p-3 space-y-2">
                <p className="text-[10px] text-text-muted leading-relaxed">
                  <strong className="text-text-secondary">What this does:</strong> DEViLBOX will send SID register
                  writes directly to your hardware via USB with cycle-exact timing — the same timing the
                  original C64 used. You'll hear authentic SID sound from real chips.
                </p>
              </div>

              <Button variant="primary" size="sm"
                onClick={() => setStep('connect')}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-accent-primary hover:bg-accent-primary/80 text-text-inverse text-sm rounded-lg transition-colors"
              >
                Set Up Hardware Output
                <ChevronRight size={16} />
              </Button>

              <Button variant="ghost" size="sm"
                onClick={handleClose}
                className="w-full text-center text-xs text-text-muted hover:text-text-secondary transition-colors py-1"
              >
                Not now — I'll set it up later in Settings
              </Button>
            </>
          )}

          {/* Step 2: Connect */}
          {step === 'connect' && (
            <>
              <div className="text-center space-y-3">
                <div className={`w-16 h-16 rounded-full flex items-center justify-center mx-auto border ${
                  connected
                    ? 'bg-accent-success/10 border-accent-success/30'
                    : checkingPaired
                      ? 'bg-accent-primary/10 border-accent-primary/30'
                      : 'bg-accent-warning/10 border-accent-warning/30'
                }`}>
                  {checkingPaired ? (
                    <div className="w-8 h-8 border-3 border-accent-primary/30 border-t-blue-400 rounded-full animate-spin" />
                  ) : (
                    <Usb className={`w-8 h-8 ${connected ? 'text-accent-success' : 'text-accent-warning'}`} />
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-text-primary">
                    {connected ? 'Connected!' : checkingPaired ? 'Connecting...' : 'Pair Your Device'}
                  </h3>
                  <p className="text-xs text-text-muted mt-1">
                    {connected
                      ? `${deviceName || 'USB-SID-Pico'} is ready.`
                      : checkingPaired
                        ? 'Checking for previously paired device...'
                        : 'This is a one-time step. Your browser needs permission to access the USB device.'
                    }
                  </p>
                </div>
              </div>

              {!connected && !checkingPaired && (
                <div className="space-y-1">
                  <p className="text-[10px] font-mono text-text-muted">Connection type</p>
                  <div className="grid grid-cols-3 gap-2">
                    {TRANSPORT_CHOICES.map((c) => {
                      const supported = c.id === 'asid'
                        ? typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator
                        : isUSBTransportSupported(c.id);
                      return (
                        <Button key={c.id} size="sm" disabled={!supported || connecting}
                          variant={transport === c.id ? 'primary' : 'default'}
                          onClick={() => setTransport(c.id)}
                          title={supported ? c.hint : `${c.label} is not available in this browser`}>
                          {c.label}
                        </Button>
                      );
                    })}
                  </div>
                  <p className="text-[9px] font-mono text-text-muted">
                    {TRANSPORT_CHOICES.find((c) => c.id === transport)?.hint}
                  </p>
                </div>
              )}

              {/* Explain the browser dialog before they see it */}
              {needsPairing && !connected && !connecting && (
                <div className="bg-accent-primary/10 border border-accent-primary/20 rounded-lg p-3 space-y-2">
                  <p className="text-[10px] text-accent-primary leading-relaxed">
                    <strong>What happens next:</strong> When you click the button below, your browser will
                    open a device selection dialog. Select <strong>"USB-SID-Pico"</strong> from the list
                    and click <strong>"Connect"</strong>.
                  </p>
                  <p className="text-[10px] text-text-muted leading-relaxed">
                    This is a browser security requirement for USB access. You only need to do this once —
                    next time, DEViLBOX will reconnect automatically.
                  </p>
                </div>
              )}

              {connected && firmware && (
                <div className="bg-dark-bgSecondary/50 border border-accent-success/20 rounded-lg p-3 space-y-1">
                  <p className="text-[10px] text-accent-success font-mono">
                    Firmware: {firmware}
                  </p>
                  {chips && chips.length > 0 && (
                    <p className="text-[10px] text-accent-success font-mono">
                      SID chips: {chips.filter(c => c.detected).map(c => `Slot ${c.slot}${c.type ? ` (${c.type})` : ''}`).join(', ') || 'Detecting...'}
                    </p>
                  )}
                </div>
              )}

              {error && (
                <div className="bg-accent-error/10 border border-accent-error/30 rounded-lg p-3 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-accent-error shrink-0 mt-0.5" />
                  <p className="text-[10px] text-accent-error leading-relaxed">{error}</p>
                </div>
              )}

              {connected ? (
                <Button variant="ghost" size="sm"
                  onClick={() => setStep('engine')}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-accent-success hover:bg-accent-success/80 text-text-inverse text-sm rounded-lg transition-colors"
                >
                  Continue
                  <ChevronRight size={16} />
                </Button>
              ) : needsPairing ? (
                <Button variant="default" size="sm"
                  onClick={handleConnect}
                  disabled={connecting}
                  className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm rounded-lg transition-colors ${
                    connecting
                      ? 'bg-dark-bgSecondary text-text-muted cursor-wait'
                      : 'bg-accent-primary hover:bg-accent-primary/80 text-text-inverse'
                  }`}
                >
                  {connecting ? (
                    <>
                      <div className="w-4 h-4 border-2 border-dark-borderLight border-t-white rounded-full animate-spin" />
                      Waiting for browser dialog...
                    </>
                  ) : (
                    <>
                      <Usb size={16} />
                      Pair USB-SID-Pico
                    </>
                  )}
                </Button>
              ) : null}
            </>
          )}

          {/* Step 3: Engine */}
          {step === 'engine' && (
            <>
              <div className="text-center space-y-3">
                <div className="w-16 h-16 rounded-full bg-accent-secondary/10 border border-accent-secondary/30 flex items-center justify-center mx-auto">
                  <Zap className="w-8 h-8 text-accent-secondary" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-text-primary">Select SID Engine</h3>
                  <p className="text-xs text-text-muted mt-1">
                    Hardware output requires the <strong className="text-text-secondary">jsSID</strong> engine.
                    It sends register writes to your USB-SID-Pico with cycle-exact timing.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                {sidEngine === 'jssid' ? (
                  <div className="bg-accent-success/10 border border-accent-success/30 rounded-lg p-3 flex items-center gap-3">
                    <Check className="w-5 h-5 text-accent-success shrink-0" />
                    <div>
                      <p className="text-xs text-accent-success font-semibold">jsSID is already selected</p>
                      <p className="text-[10px] text-text-muted mt-0.5">
                        {SID_ENGINES.jssid.description}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="bg-accent-warning/10 border border-accent-warning/30 rounded-lg p-3 flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-accent-warning shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs text-accent-warning font-semibold">
                        Current engine: {SID_ENGINES[sidEngine].name}
                      </p>
                      <p className="text-[10px] text-text-muted mt-0.5">
                        This engine does not support hardware output. Switch to jsSID to hear
                        music through your USB-SID-Pico.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <Button variant="primary" size="sm"
                onClick={handleSetEngine}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-accent-primary hover:bg-accent-primary/80 text-text-inverse text-sm rounded-lg transition-colors"
              >
                {sidEngine === 'jssid' ? 'Continue' : 'Switch to jsSID & Continue'}
                <ChevronRight size={16} />
              </Button>
            </>
          )}

          {/* Step 4: Done */}
          {step === 'done' && (
            <>
              <div className="text-center space-y-3">
                <div className="w-16 h-16 rounded-full bg-accent-success/10 border border-accent-success/30 flex items-center justify-center mx-auto">
                  <Volume2 className="w-8 h-8 text-accent-success" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-text-primary">You're All Set!</h3>
                  <p className="text-xs text-text-muted mt-1">
                    Your USB-SID-Pico is connected and ready. Load any <strong className="text-text-secondary">.sid</strong> file
                    and press play to hear it through real SID hardware.
                  </p>
                </div>
              </div>

              <div className="bg-dark-bgSecondary/50 border border-dark-border/50 rounded-lg p-3 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-muted">Device</span>
                  <span className="text-accent-success font-mono">{deviceName || 'USB-SID-Pico'}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-muted">Engine</span>
                  <span className="text-text-primary font-mono">jsSID ★ HW</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-text-muted">Transport</span>
                  <span className="text-text-primary font-mono">WebUSB (cycle-exact)</span>
                </div>
                {firmware && (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-text-muted">Firmware</span>
                    <span className="text-text-primary font-mono">{firmware}</span>
                  </div>
                )}
              </div>

              <div className="bg-accent-primary/10 border border-accent-primary/20 rounded-lg p-3">
                <p className="text-[10px] text-accent-primary leading-relaxed">
                  <strong>Tip:</strong> Audio will play through both your computer speakers and the
                  USB-SID-Pico simultaneously. Use the SID engine settings to adjust hardware-specific
                  options like clock rate and stereo output.
                </p>
              </div>

              <Button variant="ghost" size="sm"
                onClick={handleFinish}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-accent-success hover:bg-accent-success/80 text-text-inverse text-sm rounded-lg transition-colors"
              >
                <Check size={16} />
                Done — Start Playing
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
