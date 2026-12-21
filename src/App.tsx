import { useEffect, useCallback, useState, useRef } from 'react';
import { Tooltip } from 'react-tooltip';
import { 
  Header, 
  Overview, 
  DeviceTable, 
  DeviceModal,
  SettingsModal, 
  AboutModal,
  UpdateModal,
  ErrorsModal,
  WarningsModal,
  ConnectionModal,
  DebugModal,
  Footer,
  StartupScreen
} from './components';
import { OdometerDebug } from './components/Overview/OdometerDebug';
import { createWebSocketService } from './services';
import type { WebSocketService } from './services';
import { sendLaunchMetric } from './services/analytics';
import { useConnectionStore, useScanStore, useStageAvailabilityStore, useUIStore } from './store';
import { resolveWebSocketURL } from './utils';
import type { DeviceResult, WSEvent, SubnetInfo, AppInfo } from './types';
import { applyStageDefaults, applyStagePresets, STAGE_REGISTRY } from './components/Settings/stageRegistry';
import { getLastConfig, getActivePresetId, getPresetById, resolvePresetConfig } from './services/presets';
import './types/electron'; // Import electron types for global Window augmentation
import '@awesome.me/kit-d0b7f59243/icons/css/fontawesome.min.css';
import '@awesome.me/kit-d0b7f59243/icons/css/solid.min.css';
import '@awesome.me/kit-d0b7f59243/icons/css/regular.min.css';
import '@awesome.me/kit-d0b7f59243/icons/css/brands.min.css';
import 'react-tooltip/dist/react-tooltip.css';
import './styles/main.scss';

// Check for debug mode
const isOdometerDebug = new URLSearchParams(window.location.search).get('debug') === 'odometer';

// Check if running in Electron
const isElectron = !!window.electronAPI;

function App() {
  // If debug mode, show debug UI
  if (isOdometerDebug) {
    return <OdometerDebug />;
  }

  return <MainApp />;
}

function MainApp() {
  // Show startup screen when running in Electron
  const [showStartup, setShowStartup] = useState(isElectron);
  const [isLoading, setIsLoading] = useState(true);
  /** Status message displayed during phased loading. */
  const [loadingStatus, setLoadingStatus] = useState('Connecting to server…');
  /** Tracks whether the app has ever fully loaded (for detecting mid-session drops). */
  const hasLoadedOnce = useRef(false);
  /** Ref to the current WS service for the reconnect-reload helper. */
  const wsRef = useRef<WebSocketService | null>(null);
  
  // --- Connection store ---
  const {
    connectionStatus,
    setConnectionStatus,
    setConnectionError,
    setWsService,
    setAppInfo,
    mergeAppInfo,
  } = useConnectionStore();

  // --- Scan store ---
  const {
    setSubnets,
    setPortLists,
    setPipelineConfig,
    handleEvent,
    fetchScanHistory,
  } = useScanStore();

  const isTransitioning = useScanStore((s) => s.isTransitioning);

  // --- UI store ---
  const {
    selectedDevice,
    setSelectedDevice,
    showSettings,
    setShowSettings,
    showAbout,
    setShowAbout,
    showUpdate,
    setShowUpdate,
    showErrors,
    setShowErrors,
    showWarnings,
    setShowWarnings,
    showConnection,
    setShowConnection,
    showDebug,
    setShowDebug,
    setSubnetInput,
  } = useUIStore();

  const onEvent = useCallback((event: WSEvent) => {
    handleEvent(event);
  }, [handleEvent]);

  /**
   * Fetch initial data from backend after a (re-)connection is established.
   * Runs in phases so the loading screen can show meaningful status updates.
   */
  const loadInitialData = useCallback(async (ws: WebSocketService) => {
    // ── Phase 1: Fast batch (instant responses) ──────────────────────
    setLoadingStatus('Loading configuration…');

    const [subnetListRes, appInfoRes, portListsRes, stageDefaultsRes, stagePresetsRes] = await Promise.all([
      ws.listSubnets(),
      ws.getAppInfo(),
      ws.listPortsSummary(),
      ws.getStageDefaults(),
      ws.getStagePresets(),
    ]);

    // Apply stage-level defaults to the stage registry
    if (stageDefaultsRes.success && stageDefaultsRes.data) {
      applyStageDefaults(stageDefaultsRes.data as Record<string, Record<string, unknown>>);
    }

    // Apply stage presets (fast/balanced/accurate) to the stage registry
    if (stagePresetsRes.success && stagePresetsRes.data) {
      applyStagePresets(stagePresetsRes.data as Record<string, Record<string, Record<string, unknown>>>);
    }

    // Set available subnets
    if (subnetListRes.success && Array.isArray(subnetListRes.data)) {
      const subnets = subnetListRes.data as SubnetInfo[];
      setSubnets(subnets);
      if (subnets.length > 0) {
        setSubnetInput(subnets[0].subnet);
      }
    }

    // Set port lists
    if (portListsRes.success && Array.isArray(portListsRes.data)) {
      setPortLists(portListsRes.data as { name: string; count: number }[]);
    }

    // Restore pipeline config from last save or active preset.
    // When smart stage selection is enabled, skip restoring saved stages —
    // they'll be populated by fetchAutoStages() once the subnet validates.
    const { autoStagesEnabled } = useScanStore.getState();
    if (!autoStagesEnabled) {
      const lastConfig = getLastConfig();
      if (lastConfig) {
        setPipelineConfig(lastConfig);
      } else {
        // Try resolving from active preset using stage registry defaults
        const activeId = getActivePresetId();
        const preset = activeId ? getPresetById(activeId) : getPresetById('balanced');
        if (preset) {
          // Build default stage list from stage registry
          const defaultStages = STAGE_REGISTRY.map((meta) => ({
            stage_type: meta.type,
            config: structuredClone(meta.defaultConfig),
          }));
          const resolved = resolvePresetConfig(preset, defaultStages);
          if (resolved) setPipelineConfig(resolved);
        }
      }
    }

    // Set fast app info from backend (no ARP/update fields yet)
    if (appInfoRes.success && appInfoRes.data) {
      setAppInfo(appInfoRes.data as AppInfo);
      void sendLaunchMetric((appInfoRes.data as AppInfo).version);
    }

    // Restore scan history from backend (ScanManager retains state across refreshes)
    await fetchScanHistory();

    // ── Phase 2: Stage availability ──────────────────────────────────
    // Which stages can run (and which are beta) now comes from the backend's
    // `tools.stage_availability`, which replaces the old client-side
    // `tools.arp_supported` gate. Prime it for the default subnet so the beta
    // badges and disabled states are ready before the user opens a picker.
    // The store swallows failures: an older backend just leaves every stage enabled.
    setLoadingStatus('Checking system capabilities…');

    const initialSubnet = useUIStore.getState().subnetInput;
    if (initialSubnet) {
      await useStageAvailabilityStore.getState().fetchAvailability(initialSubnet);
    }

    // ── Phase 3: Update check ────────────────────────────────────────
    setLoadingStatus('Checking for updates…');

    const updateRes = await ws.checkForUpdates();
    if (updateRes.success && updateRes.data) {
      const { update_available, latest_version } = updateRes.data as {
        update_available: boolean;
        latest_version: string | null;
      };
      mergeAppInfo({ update_available, latest_version: latest_version ?? undefined });
    }
  }, [setSubnets, setSubnetInput, setPortLists, setPipelineConfig, setAppInfo, mergeAppInfo, fetchScanHistory]);

  // When status transitions back to 'connected' after the initial load,
  // re-fetch data (handles reconnects and server-URL changes).
  // Also handles completing initial load when auto-reconnect succeeds.
  useEffect(() => {
    if (connectionStatus === 'disconnected' || connectionStatus === 'connecting') {
      // Surface reconnection attempts so the user knows we're still trying
      if (!hasLoadedOnce.current) {
        setLoadingStatus('Connecting to server…');
      }
      return;
    }
    if (connectionStatus !== 'connected') return;
    const ws = wsRef.current;
    if (!ws) return;

    if (!hasLoadedOnce.current) {
      // First successful connection (from auto-reconnect after initial failure)
      loadInitialData(ws)
        .then(() => {
          hasLoadedOnce.current = true;
          setIsLoading(false);
        })
        .catch((err) => {
          console.error('Failed to load initial data after reconnect:', err);
        });
    } else {
      // Subsequent reconnection
      loadInitialData(ws).catch((err) => {
        console.error('Failed to reload data after reconnect:', err);
      });
    }
  }, [connectionStatus, loadInitialData]);

  useEffect(() => {
    // Don't connect to WebSocket until startup is complete
    if (showStartup) {
      return;
    }

    let cancelled = false;

    const boot = async () => {
      // Resolve the best WS URL (may query mDNS discovery)
      const wsUrl = await resolveWebSocketURL();
      if (cancelled) return;

      const ws = createWebSocketService({
        url: wsUrl,
        // 0 = unlimited retries — never give up during initial startup.
        // Once loaded, the ConnectionModal handles manual reconnection.
        maxReconnectAttempts: 0,
        onStatusChange: (status) => {
          if (!cancelled) {
            setConnectionStatus(status);
            // Auto-show connection modal on disconnect/error after initial load
            if ((status === 'disconnected' || status === 'error') && hasLoadedOnce.current) {
              setShowConnection(true);
            }
            // Auto-close blocking connection modal on successful reconnect
            if (status === 'connected') {
              setConnectionError(null);
              setShowConnection(false);
            }
          }
        },
        onEvent,
      });

      wsRef.current = ws;
      setWsService(ws);

      try {
        await ws.connect();
        if (cancelled) return;

        // Switch from indeterminate to determinate progress
        setLoadingStatus('Loading configuration…');

        // Connected — load initial data
        await loadInitialData(ws);
        if (cancelled) return;

        hasLoadedOnce.current = true;
        setIsLoading(false);
      } catch {
        if (cancelled) return;
        // First attempt failed — the WS service's built-in auto-reconnect
        // (exponential backoff) keeps trying in the background.
        // The connectionStatus effect will finish loading once it connects.
      }
    };

    boot();

    return () => {
      cancelled = true;
      if (wsRef.current) wsRef.current.disconnect();
    };
  }, [setConnectionStatus, setConnectionError, setWsService, setAppInfo, setSubnets, setSubnetInput, setPortLists, setShowConnection, onEvent, showStartup, loadInitialData]);

  const handleDeviceClick = (device: DeviceResult) => {
    setSelectedDevice(device);
  };

  const handleStartupReady = useCallback(() => {
    setShowStartup(false);
  }, []);

  // Show startup screen while Python backend is initializing (Electron only)
  if (showStartup) {
    return <StartupScreen onReady={handleStartupReady} />;
  }

  // Show loading state until WebSocket is connected and data is loaded
  if (isLoading) {
    return (
      <div className="app-container app-loading">
        <div className="loading-screen">
          <div className="loading-header">
            <div className="loading-logo">
              <img src="./android-chrome-192x192.png" alt="LANscape" className="loading-logo-img" />
            </div>
            <h1 className="loading-title">LANscape</h1>
            <p className="loading-subtitle">Local Network Scanner</p>
          </div>
          <div className="loading-progress">
            <p className="loading-status">
              {loadingStatus}
            </p>
            <div className="loading-bar">
              <div className="loading-bar-fill loading-bar-indeterminate" />
            </div>
            <button className="loading-btn-link" onClick={() => setShowConnection(true)}>
              <i className="fa-solid fa-gear"></i>
              Connection Settings
            </button>
          </div>
        </div>
        {/* Connection modal shown as blocking overlay when initial connect fails */}
        <ConnectionModal
          isOpen={showConnection}
          onClose={() => setShowConnection(false)}
          blocking
        />
      </div>
    );
  }

  // Determine whether to show the connection-lost overlay.
  // This is true when connection drops mid-session OR on initial failure.
  const connectionLost = showConnection && connectionStatus !== 'connected';

  return (
    <div className="app-container">
      <Header />
      
      <main className={`app-main ${isTransitioning ? 'scan-transitioning' : 'scan-visible'}`}>
        <Overview />
        <DeviceTable onDeviceClick={handleDeviceClick} />
      </main>

      <Footer />

      {/* Modals */}
      <SettingsModal 
        isOpen={showSettings} 
        onClose={() => setShowSettings(false)} 
      />
      
      <AboutModal 
        isOpen={showAbout} 
        onClose={() => setShowAbout(false)} 
      />

      <UpdateModal
        isOpen={showUpdate}
        onClose={() => setShowUpdate(false)}
      />
      
      <ErrorsModal 
        isOpen={showErrors} 
        onClose={() => setShowErrors(false)} 
      />

      <WarningsModal
        isOpen={showWarnings}
        onClose={() => setShowWarnings(false)}
      />

      <DebugModal
        isOpen={showDebug}
        onClose={() => setShowDebug(false)}
      />

      {/* Connection modal — blocking when connection is lost, closeable when manually opened */}
      <ConnectionModal
        isOpen={showConnection}
        onClose={() => setShowConnection(false)}
        blocking={connectionLost}
      />
      
      {selectedDevice && (
        <DeviceModal 
          device={selectedDevice} 
          onClose={() => setSelectedDevice(null)} 
        />
      )}
      
      {/* Global tooltip - any element with data-tooltip-id="tooltip" will use this */}
      <Tooltip id="tooltip" />
    </div>
  );
}

export default App;
