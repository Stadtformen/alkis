import {regionAt} from './services.mjs';

// The station and tunnel layers are subsets of two different ALKIS classes.
// Use the same split for imported files, the legend and live WFS results.
export function acceptsCode(key,code){
  switch(key){
    case 'station':return code==='3094';
    case 'build':return code!=='3094';
    case 'tunnel':return code==='1870';
    case 'other':return code!=='1870';
    default:return true;
  }
}

export const crossing=[344769.937,5677246.051];
const presets={
  start:[344017.087,5676529.333,641.25,'0yJrg','other,tunnel,build,station,wall,road'],
  kit:[344046,5676656,190,'0yJrg','tunnel,build,station,road'],
  gabel:[344040,5676566,142,'1j5xg','tunnel,road'],
  garage:[344345,5677120,262,'09TUr','tunnel,build,station'],
  stadttor:[343628,5676107,240,'','other,tunnel,wall,road'],
  ubahn:[345200,5677180,1250,'','tunnel,station,rail',['1200','1870','3094']],
  kreuzung:[...crossing,188,'','tunnel,station,rail'],
  heine:[344831,5677367,516,'0GHfu','tunnel,station,rail'],
  oberbilk:[346892,5675311,244,'0TDtu','tunnel,station,rail'],
  bunker2020:[346460,5677660,12800,'','archiv',['3074']],
  kataster2020:[347700.5,5676948.9,190,'','archiv,parzellen'],
  augsburg:[640520,5359042,720,'','other,tunnel,build,track'],
  muenchen:[691604,5334752,720,'','other,tunnel,build,track']
};

// Old bookmarks still open the exact detail as an individual map view.
const legacy={
  rampen:[344132,5676435,218,'1155j','tunnel,wall,road'],
  bruecke:[343995,5676520,395,'1j5xi','other,tunnel,wall']
};

export function readView(hash){
  const [key,query]=hash.replace(/^#/,'').split('?');
  if(key==='map'){
    const p=new URLSearchParams(query);
    const [x,y,span]=['x','y','m'].map(k=>Number(p.get(k)));
    const state=regionAt(x,y);
    if(x>=100000&&x<=900000&&y>=5000000&&y<=6500000&&Number.isFinite(span)&&span>0){
      const filters=(p.get('filter')||'').split(',').filter(Boolean);
      return {key:'custom',x,y,span,...(filters.length?{filters}:{}),selected:p.get('id')||'',photo:p.get('dop')!=='0',
        layers:(p.get('show')??(state==='BY'?'other,tunnel,build,track':'other,tunnel,build,station,wall,road')).split(',')};
    }
  }
  const old=Object.hasOwn(legacy,key);
  const name=old?'custom':Object.hasOwn(presets,key)?key:'start';
  const [x,y,span,id,show,filters]=old?legacy[key]:presets[name];
  return {key:name,x,y,span,...(filters?{filters}:{}),selected:id?'DENW20AL000'+id:'',photo:true,layers:show.split(',')};
}

// Keep the selected scale. Only shift the initial camera when the tower or
// police headquarters would fall outside the screen. Shared links stay exact.
export function overviewCenter(width,height){
  const [x,y,span]=presets.start;
  const scale=Math.min(width,height)/span;
  return [Math.min(x,343634+width/(2*scale)),Math.min(y,5676115+height/(2*scale))];
}
