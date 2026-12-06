// Ethereum Keccak-256, not FIPS SHA3-256. Offline evidence only.
const MASK=(1n<<64n)-1n;
const RC=[0x1n,0x8082n,0x800000000000808an,0x8000000080008000n,0x808bn,0x80000001n,0x8000000080008081n,0x8000000000008009n,0x8an,0x88n,0x80008009n,0x8000000an,0x8000808bn,0x800000000000008bn,0x8000000000008089n,0x8000000000008003n,0x8000000000008002n,0x8000000000000080n,0x800an,0x800000008000000an,0x8000000080008081n,0x8000000000008080n,0x80000001n,0x8000000080008008n];
const ROT=[0,1,62,28,27,36,44,6,55,20,3,10,43,25,39,41,45,15,21,8,18,2,61,56,14];
const rot=(v,n)=>((v<<BigInt(n))|(v>>BigInt(64-n)))&MASK;
function permute(a){
 const c=Array(5),d=Array(5),b=Array(25);
 for(const rc of RC){
  for(let x=0;x<5;x++)c[x]=a[x]^a[x+5]^a[x+10]^a[x+15]^a[x+20];
  for(let x=0;x<5;x++)d[x]=c[(x+4)%5]^rot(c[(x+1)%5],1);
  for(let y=0;y<5;y++)for(let x=0;x<5;x++){
   const i=x+5*y;b[y+5*((2*x+3*y)%5)]=rot(a[i]^d[x],ROT[i]);
  }
  for(let y=0;y<5;y++)for(let x=0;x<5;x++)a[x+5*y]=b[x+5*y]^((~b[(x+1)%5+5*y])&b[(x+2)%5+5*y]);
  a[0]^=rc;
 }
}
export function keccak256(input){
 if(!Buffer.isBuffer(input))throw new TypeError('Keccak input must be Buffer');
 const rate=136,padded=Buffer.alloc(Math.ceil((input.length+1)/rate)*rate);
 input.copy(padded);padded[input.length]=1;padded[padded.length-1]|=128;
 const a=Array(25).fill(0n);
 for(let off=0;off<padded.length;off+=rate){
  for(let i=0;i<rate/8;i++)a[i]^=padded.readBigUInt64LE(off+8*i);
  permute(a);
 }
 const out=Buffer.alloc(32);for(let i=0;i<4;i++)out.writeBigUInt64LE(a[i],8*i);
 return '0x'+out.toString('hex');
}
