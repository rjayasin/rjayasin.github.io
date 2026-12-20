// Two-body orbits for /sky/'s asteroids and comets: positions from JPL's
// osculating elements, and the magnitudes they'd show from Earth.
//   SkyKepler.helio(el, jd) -> [x, y, z] heliocentric, J2000 equatorial, au
//   SkyKepler.asteroidMag(H, G, r, delta, R) and cometMag(M1, K1, r, delta)
// el = { q, e, i, om, w, tp } (au, degrees, perihelion time as a JD). Ignoring
// the planets' pull is good to a fraction of a degree for a year or two from
// the elements' epoch, plenty for pointing a phone.
(function () {
  const RAD = Math.PI / 180;
  const K = 0.01720209895; // Gaussian gravitational constant, rad/day
  const EPS = 23.4392911 * RAD; // J2000 obliquity

  // Position in the orbit's plane, x towards perihelion.
  function inPlane(q, e, dt) {
    if (Math.abs(e - 1) < 1e-4) {
      // Parabola: Barker's equation, D + D³/3 = k·dt / √(2q³), D = tan(ν/2).
      const X = (K * dt) / Math.sqrt(2 * q * q * q);
      let D = Math.cbrt(3 * X);
      for (let n = 0; n < 30; n++) D -= (D + (D * D * D) / 3 - X) / (1 + D * D);
      return [q * (1 - D * D), 2 * q * D];
    }
    const a = q / Math.abs(1 - e);
    const M = (K / Math.sqrt(a * a * a)) * dt;
    if (e < 1) {
      const Mw = Math.atan2(Math.sin(M), Math.cos(M));
      let E = e < 0.8 ? Mw : Math.PI * Math.sign(Mw || 1);
      for (let n = 0; n < 50; n++) {
        const dE = (E - e * Math.sin(E) - Mw) / (1 - e * Math.cos(E));
        E -= dE;
        if (Math.abs(dE) < 1e-12) break;
      }
      return [a * (Math.cos(E) - e), a * Math.sqrt(1 - e * e) * Math.sin(E)];
    }
    // Hyperbola: e·sinh H − H = M.
    let H = Math.asinh(M / e);
    for (let n = 0; n < 50; n++) {
      const dH = (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1);
      H -= dH;
      if (Math.abs(dH) < 1e-12) break;
    }
    return [a * (e - Math.cosh(H)), a * Math.sqrt(e * e - 1) * Math.sinh(H)];
  }

  function helio(el, jd) {
    const [x, y] = inPlane(el.q, el.e, jd - el.tp);
    const O = el.om * RAD;
    const w = el.w * RAD;
    const i = el.i * RAD;
    const cO = Math.cos(O);
    const sO = Math.sin(O);
    const cw = Math.cos(w);
    const sw = Math.sin(w);
    const ci = Math.cos(i);
    const si = Math.sin(i);
    // Orbit plane to ecliptic, then ecliptic to equatorial.
    const xe = (cO * cw - sO * sw * ci) * x + (-cO * sw - sO * cw * ci) * y;
    const ye = (sO * cw + cO * sw * ci) * x + (-sO * sw + cO * cw * ci) * y;
    const ze = sw * si * x + cw * si * y;
    return [xe, Math.cos(EPS) * ye - Math.sin(EPS) * ze, Math.sin(EPS) * ye + Math.cos(EPS) * ze];
  }

  // H–G magnitude system; r, delta, R: Sun–body, Earth–body, Sun–Earth (au).
  function asteroidMag(H, G, r, delta, R) {
    const cosA = Math.max(-1, Math.min(1, (r * r + delta * delta - R * R) / (2 * r * delta)));
    const t = Math.tan(Math.acos(cosA) / 2);
    const p1 = Math.exp(-3.33 * Math.pow(t, 0.63));
    const p2 = Math.exp(-1.87 * Math.pow(t, 1.22));
    return H + 5 * Math.log10(r * delta) - 2.5 * Math.log10((1 - G) * p1 + G * p2);
  }

  const cometMag = (M1, K1, r, delta) => M1 + 5 * Math.log10(delta) + K1 * Math.log10(r);

  self.SkyKepler = { helio, asteroidMag, cometMag };
})();
