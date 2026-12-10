import L from 'leaflet';

// Expose Leaflet globally before UMD plugins (leaflet.heat, leaflet.markercluster) load
if (typeof window !== 'undefined' && !window.L) {
  window.L = L;
}

export default L;
