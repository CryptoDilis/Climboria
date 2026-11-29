// Local synthetic admission checks, NOT independently audited production cryptography.
// Node crypto remains the signature verifier. Require canonical nonidentity prime-subgroup points.
import {types} from 'node:util';
const P=(1n<<255n)-19n,L=(1n<<252n)+27742317777372353535851937790883648493n;
const mod=x=>((x%P)+P)%P;
function pow(a,n){let r=1n;a=mod(a);while(n){if(n&1n)r=mod(r*a);a=mod(a*a);n>>=1n;}return r;}
const D=mod(-121665n*pow(121666n,P-2n)),I=pow(2n,(P-1n)/4n);
const le=b=>BigInt('0x'+Buffer.from(b).reverse().toString('hex'));
function add(a,b){
 const [x,y,z,t]=a,[u,v,w,s]=b;
 const A=mod((y-x)*(v-u)),B=mod((y+x)*(v+u)),C=mod(2n*D*t*s),E=mod(B-A);
 const DD=mod(2n*z*w),F=mod(DD-C),G=mod(DD+C),H=mod(B+A);
 return [mod(E*F),mod(G*H),mod(F*G),mod(E*H)];
}
function pointOK(bytes){
 if(bytes.length!==32)return false;
 const raw=le(bytes),sign=raw>>255n,y=raw&((1n<<255n)-1n);
 if(y>=P)return false;
 const yy=mod(y*y),den=mod(D*yy+1n);
 if(!den)return false;
 const xx=mod((yy-1n)*pow(den,P-2n));
 let x=pow(xx,(P+3n)/8n);
 if(mod(x*x)!==xx)x=mod(x*I);
 if(mod(x*x)!==xx||(x===0n&&sign===1n))return false;
 if((x&1n)!==sign)x=mod(-x);
 if(x===0n&&y===1n)return false;
 let q=[0n,1n,1n,0n],a=[x,y,1n,mod(x*y)],n=L;
 while(n){if(n&1n)q=add(q,a);a=add(a,a);n>>=1n;}
 return q[2]!==0n&&q[0]===0n&&mod(q[1]-q[2])===0n;
}
export function strictEd25519Key(key){
 if(!Buffer.isBuffer(key)||!pointOK(key))throw new Error('INVALID_SOURCE_KEY');
}
export function strictEd25519Signature(signature){
 if(!Buffer.isBuffer(signature)||signature.length!==64||!pointOK(signature.subarray(0,32))||
 le(signature.subarray(32))>=L)throw new Error('INVALID_SIGNATURE');
}
// Reject proxies before reflection; reject getters/setters, symbols, extra fields, and nonstrings.
export function snapshotStrings(o,keys){
 if(!o||typeof o!=='object'||types.isProxy(o)||Object.getPrototypeOf(o)!==Object.prototype)
 throw new Error('INVALID_SHAPE');
 const d=Object.getOwnPropertyDescriptors(o);
 if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!Object.hasOwn(d,k)||!Object.hasOwn(d[k],'value')||typeof d[k].value!=='string'))
 throw new Error('INVALID_SHAPE');
 return Object.freeze(Object.fromEntries(keys.map(k=>[k,d[k].value])));
}
export function snapshotArray(a,min,max,copy){
 if(!a||typeof a!=='object'||types.isProxy(a)||!Array.isArray(a)||Object.getPrototypeOf(a)!==Array.prototype)
 throw new Error('INVALID_SHAPE');
 const d=Object.getOwnPropertyDescriptors(a),n=d.length.value;
 if(n<min||n>max||Reflect.ownKeys(d).length!==n+1)throw new Error('INVALID_SHAPE');
 const out=[];
 for(let i=0;i<n;++i){const p=d[String(i)];if(!p||!Object.hasOwn(p,'value'))throw new Error('INVALID_SHAPE');out.push(copy(p.value));}
 return Object.freeze(out);
}
