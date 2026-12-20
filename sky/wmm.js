// Magnetic declination from the World Magnetic Model 2025 (NOAA / BGS,
// public domain; valid 2025–2030). An iPhone's compass reports magnetic
// north, and the sky is laid out against true north, so /sky/ turns the
// compass by the declination at the observer: east is positive.
//   SkyWMM.declination(latDeg, lonDeg, heightKm, date) -> degrees
// Follows the WMM technical report: geodetic to geocentric coordinates, the
// spherical-harmonic sum with Schmidt semi-normalized Legendre functions,
// then the field rotated back to the geodetic frame.
(function () {
  const EPOCH = 2025.0;
  const N = 12;
  // g, h, dg/dt, dh/dt (nT, nT/yr) for n = 1..12, m = 0..n.
  // prettier-ignore
  const C = [
    -29351.8,0,12,0,
    -1410.8,4545.4,9.7,-21.5,
    -2556.6,0,-11.6,0,
    2951.1,-3133.6,-5.2,-27.7,
    1649.3,-815.1,-8,-12.1,
    1361,0,-1.3,0,
    -2404.1,-56.6,-4.2,4,
    1243.8,237.5,0.4,-0.3,
    453.6,-549.5,-15.6,-4.1,
    895,0,-1.6,0,
    799.5,278.6,-2.4,-1.1,
    55.7,-133.9,-6,4.1,
    -281.1,212,5.6,1.6,
    12.1,-375.6,-7,-4.4,
    -233.2,0,0.6,0,
    368.9,45.4,1.4,-0.5,
    187.2,220.2,0,2.2,
    -138.7,-122.9,0.6,0.4,
    -142,43,2.2,1.7,
    20.9,106.1,0.9,1.9,
    64.4,0,-0.2,0,
    63.8,-18.4,-0.4,0.3,
    76.9,16.8,0.9,-1.6,
    -115.7,48.8,1.2,-0.4,
    -40.9,-59.8,-0.9,0.9,
    14.9,10.9,0.3,0.7,
    -60.7,72.7,0.9,0.9,
    79.5,0,0,0,
    -77,-48.9,-0.1,0.6,
    -8.8,-14.4,-0.1,0.5,
    59.3,-1,0.5,-0.8,
    15.8,23.4,-0.1,0,
    2.5,-7.4,-0.8,-1,
    -11.1,-25.1,-0.8,0.6,
    14.2,-2.3,0.8,-0.2,
    23.2,0,-0.1,0,
    10.8,7.1,0.2,-0.2,
    -17.5,-12.6,0,0.5,
    2,11.4,0.5,-0.4,
    -21.7,-9.7,-0.1,0.4,
    16.9,12.7,0.3,-0.5,
    15,0.7,0.2,-0.6,
    -16.8,-5.2,0,0.3,
    0.9,3.9,0.2,0.2,
    4.6,0,0,0,
    7.8,-24.8,-0.1,-0.3,
    3,12.2,0.1,0.3,
    -0.2,8.3,0.3,-0.3,
    -2.5,-3.3,-0.3,0.3,
    -13.1,-5.2,0,0.2,
    2.4,7.2,0.3,-0.1,
    8.6,-0.6,-0.1,-0.2,
    -8.7,0.8,0.1,0.4,
    -12.9,10,-0.1,0.1,
    -1.3,0,0.1,0,
    -6.4,3.3,0,0,
    0.2,0,0.1,0,
    2,2.4,0.1,-0.2,
    -1,5.3,0,0.1,
    -0.6,-9.1,-0.3,-0.1,
    -0.9,0.4,0,0.1,
    1.5,-4.2,-0.1,0,
    0.9,-3.8,-0.1,-0.1,
    -2.7,0.9,0,0.2,
    -3.9,-9.1,0,0,
    2.9,0,0,0,
    -1.5,0,0,0,
    -2.5,2.9,0,0.1,
    2.4,-0.6,0,0,
    -0.6,0.2,0,0.1,
    -0.1,0.5,-0.1,0,
    -0.6,-0.3,0,0,
    -0.1,-1.2,0,0.1,
    1.1,-1.7,-0.1,0,
    -1,-2.9,-0.1,0,
    -0.2,-1.8,-0.1,0,
    2.6,-2.3,-0.1,0,
    -2,0,0,0,
    -0.2,-1.3,0,0,
    0.3,0.7,0,0,
    1.2,1,0,-0.1,
    -1.3,-1.4,0,0.1,
    0.6,0,0,0,
    0.6,0.6,0.1,0,
    0.5,-0.1,0,0,
    -0.1,0.8,0,0,
    -0.4,0.1,0,0,
    -0.2,-1,-0.1,0,
    -1.3,0.1,0,0,
    -0.7,0.2,-0.1,-0.1
  ];

  function declination(lat, lon, heightKm, date) {
    const rad = Math.PI / 180;
    const yr = date.getUTCFullYear();
    const dt = yr + (date - Date.UTC(yr, 0, 1)) / (365.25 * 864e5) - EPOCH;

    // Geodetic (WGS 84) to geocentric spherical.
    const A = 6378.137;
    const F = 1 / 298.257223563;
    const E2 = F * (2 - F);
    const phi = lat * rad;
    const lam = lon * rad;
    const sp = Math.sin(phi);
    const rc = A / Math.sqrt(1 - E2 * sp * sp);
    const p = (rc + heightKm) * Math.cos(phi);
    const z = (rc * (1 - E2) + heightKm) * sp;
    const r = Math.hypot(p, z);
    const phig = Math.asin(z / r);

    // Legendre functions of sin(phig) and their derivatives (by colatitude
    // until normalized), indexed n * (n + 1) / 2 + m.
    const x = Math.sin(phig);
    const s = Math.cos(phig);
    const size = ((N + 1) * (N + 2)) / 2;
    const P = new Float64Array(size);
    const dP = new Float64Array(size);
    P[0] = 1;
    for (let n = 1; n <= N; n++) {
      for (let m = 0; m <= n; m++) {
        const i = (n * (n + 1)) / 2 + m;
        if (n === m) {
          const j = ((n - 1) * n) / 2 + m - 1;
          P[i] = s * P[j];
          dP[i] = s * dP[j] + x * P[j];
        } else {
          const j = ((n - 1) * n) / 2 + m;
          P[i] = x * P[j];
          dP[i] = x * dP[j] - s * P[j];
          if (m <= n - 2) {
            const k = ((n - 1) * (n - 1) - m * m) / ((2 * n - 1) * (2 * n - 3));
            const j2 = ((n - 2) * (n - 1)) / 2 + m;
            P[i] -= k * P[j2];
            dP[i] -= k * dP[j2];
          }
        }
      }
    }
    // Schmidt semi-normalization; the sign flip makes dP a latitude derivative.
    let s0 = 1;
    for (let n = 1; n <= N; n++) {
      s0 *= (2 * n - 1) / n;
      let sm = s0;
      for (let m = 0; m <= n; m++) {
        if (m > 0) sm *= Math.sqrt(((n - m + 1) * (m === 1 ? 2 : 1)) / (n + m));
        const i = (n * (n + 1)) / 2 + m;
        P[i] *= sm;
        dP[i] *= -sm;
      }
    }

    const RE = 6371.2;
    let bx = 0;
    let by = 0;
    let bz = 0;
    let c = 0;
    for (let n = 1; n <= N; n++) {
      const rr = Math.pow(RE / r, n + 2);
      for (let m = 0; m <= n; m++, c++) {
        const i = (n * (n + 1)) / 2 + m;
        const g = C[c * 4] + dt * C[c * 4 + 2];
        const h = C[c * 4 + 1] + dt * C[c * 4 + 3];
        const cm = Math.cos(m * lam);
        const sm = Math.sin(m * lam);
        bz -= rr * (g * cm + h * sm) * (n + 1) * P[i];
        by += rr * (g * sm - h * cm) * m * P[i];
        bx -= rr * (g * cm + h * sm) * dP[i];
      }
    }
    // Near the poles the east component is ill-defined; north is too.
    by = Math.abs(s) > 1e-10 ? by / s : 0;
    const psi = phig - phi;
    const bxGeo = bx * Math.cos(psi) - bz * Math.sin(psi);
    return Math.atan2(by, bxGeo) / rad;
  }

  self.SkyWMM = { declination };
})();
