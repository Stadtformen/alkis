// EPSG:25832 (ETRS89, GRS80) ↔ fractional XYZ tiles at zoom 15 (Web Mercator).
// Designed for Bavaria, about 8.9–13.9° E and 47.2–50.6° N. Keep UTM zone 32
// even east of 12°. As in EPSG:25832 → 3857, no epoch shift is applied.
// Krüger series through n⁴, see https://proj.org/en/stable/operations/projections/tmerc.html
const f=1/298.257222101, e=Math.sqrt(f*(2-f)), n=f/(2-f);
const scale=0.9996*6378137/(1+n)*(1+n**2/4+n**4/64);
const central=9*Math.PI/180, half=2**14, radiansPerTile=Math.PI/half;
const forward=[
  n/2-2*n**2/3+5*n**3/16+41*n**4/180,
  13*n**2/48-3*n**3/5+557*n**4/1440,
  61*n**3/240-103*n**4/140,
  49561*n**4/161280
];
const inverse=[
  -n/2+2*n**2/3-37*n**3/96+n**4/360,
  -(n**2)/48-n**3/15+437*n**4/1440,
  -17*n**3/480+37*n**4/840,
  -4397*n**4/161280
];

// Each term is the complex sine of the *original* pair xi + i eta.
function series(xi,eta,coefficients){
  let a=xi,b=eta;
  for(let i=0;i<coefficients.length;i++){
    const k=2*(i+1),c=coefficients[i];
    a+=c*Math.sin(k*xi)*Math.cosh(k*eta);
    b+=c*Math.cos(k*xi)*Math.sinh(k*eta);
  }
  return [a,b];
}

// Web Mercator ordinate u = asinh(tan(latitude)), so tanh(u) = sin(latitude).
const correction=u=>e*Math.atanh(e*Math.tanh(u));

export function toTile(east,north){
  const [xi,eta]=series(north/scale,(east-500000)/scale,inverse);
  const sh=Math.sinh(eta),c=Math.cos(xi);
  const lon=central+Math.atan2(sh,c);
  const conformal=Math.asinh(Math.sin(xi)/Math.hypot(sh,c));
  let u=conformal;
  for(let i=0;i<5;i++)u=conformal+correction(u);
  return [half+lon/radiansPerTile,half-u/radiansPerTile];
}

export function fromTile(x,y){
  const lon=(x-half)*radiansPerTile-central, u=(half-y)*radiansPerTile;
  const t=Math.sinh(u-correction(u)),c=Math.cos(lon);
  const [xi,eta]=series(Math.atan2(t,c),Math.asinh(Math.sin(lon)/Math.hypot(t,c)),forward);
  return [500000+scale*eta,scale*xi];
}
