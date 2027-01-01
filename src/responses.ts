import { MessageFlags } from 'discord.js';

// Keep the acknowledgement mode explicit: deleting @original after a public
// message update would delete the actual Ticket / Control Center message.
type Ack = 'reply' | 'public-update' | 'private-update';
type Schedule = (fn:()=>void, ms:number)=>()=>void;
type Pending = {remove:()=>Promise<void>;cancel:()=>void};
const schedule:Schedule=(fn,ms)=>{const timer=setTimeout(fn,ms);timer.unref();return ()=>clearTimeout(timer);};
export const RESPONSE_TIMES={success:3000,error:10000,menu:60000,exportTracking:14*60*1000} as const;
const quietMentions={parse:[] as never[]};

export class CleanResponses {
  private readonly ack=new WeakMap<object,Ack>();
  private readonly pending=new Map<string,Pending>();
  constructor(privateSchedule:Schedule=schedule){this.schedule=privateSchedule;}
  private readonly schedule:Schedule;
  private key(i:any,kind:string){return [i.guildId??i.guild?.id??'',i.channelId??i.channel?.id??'',i.user?.id??'',kind].join(':');}
  private privateSource(i:any){return i.message?.flags?.has(MessageFlags.Ephemeral)===true;}
  async acknowledge(i:any,publicIds:(string|undefined)[]=[],privateMenu=false){
    if(privateMenu&&this.privateSource(i)){
      await i.deferUpdate();this.ack.set(i,'private-update');
    }else if(i.message?.id&&publicIds.includes(i.message.id)&&!this.privateSource(i)){
      await i.deferUpdate();this.ack.set(i,'public-update');
    }else{
      await i.deferReply({flags:MessageFlags.Ephemeral});this.ack.set(i,'reply');
    }
  }
  private async remove(fn:()=>Promise<unknown>){try{await fn();}catch{/* Already dismissed, deleted or expired. */}}
  private async replace(key:string,remove:()=>Promise<unknown>,ms:number,expireDelete=true){
    const old=this.pending.get(key);
    const entry:Pending={remove:()=>this.remove(remove),cancel:()=>{}};
    entry.cancel=this.schedule(()=>{
      if(this.pending.get(key)!==entry)return;
      this.pending.delete(key);
      if(expireDelete)void entry.remove();
    },ms);
    this.pending.set(key,entry);
    if(old){old.cancel();await old.remove();}
  }
  async silent(i:any){
    // No response at all after a public update. Only delete ephemeral replies.
    const mode=this.ack.get(i);
    if(mode==='reply'||mode==='private-update')await this.remove(()=>i.deleteReply());
  }
  async notice(i:any,content:string,ms:number=RESPONSE_TIMES.error){
    const key=this.key(i,'notice');
    const mode=this.ack.get(i);
    // A public deferred update must NEVER edit/delete @original for a notice.
    // A private transfer picker is also left intact when its input is invalid.
    if(mode==='public-update'||mode==='private-update'||i.replied||(i.deferred&&mode!=='reply')){
      const msg=await i.followUp({content,flags:MessageFlags.Ephemeral,allowedMentions:quietMentions});
      await this.replace(key,()=>i.webhook.deleteMessage(msg.id),ms);
    }else if(mode==='reply'){
      await i.editReply({content,components:[],allowedMentions:quietMentions});
      await this.replace(key,()=>i.deleteReply(),ms);
    }else{
      await i.reply({content,flags:MessageFlags.Ephemeral,allowedMentions:quietMentions});
      this.ack.set(i,'reply');
      await this.replace(key,()=>i.deleteReply(),ms);
    }
  }
  async success(i:any,content='✅ บันทึกสำเร็จ'){await this.notice(i,content,RESPONSE_TIMES.success).catch(()=>{});}
  async menu(i:any,content:string,components:any[]){
    await i.reply({content,components,flags:MessageFlags.Ephemeral,allowedMentions:quietMentions});
    this.ack.set(i,'reply');
    // Only one transfer picker per user and channel. It is not a card/log.
    await this.replace(this.key(i,'transfer'),()=>i.deleteReply(),RESPONSE_TIMES.menu);
  }
  async dismiss(i:any){
    if(!this.privateSource(i))throw Error('ปิดได้เฉพาะข้อความส่วนตัวของ Srisrawat Bot');
    await this.acknowledge(i,[],true);
    await this.silent(i);
  }
  async keepExport(i:any,kind:string){
    // Keep the latest explicitly requested download accessible; no auto-delete
    // timer for the file itself. Tracking expires before the webhook token.
    if(this.ack.get(i)==='reply')await this.replace(this.key(i,'export:'+kind),()=>i.deleteReply(),RESPONSE_TIMES.exportTracking,false);
  }
}
export const responses=new CleanResponses();
