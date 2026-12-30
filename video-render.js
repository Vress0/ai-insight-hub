// The caller can preload an illustration sheet. Drawing itself needs no I/O or clock.
(() => {
  'use strict';
  const W=720,H=1280,TAU=Math.PI*2;
  const clamp=x=>Math.min(1,Math.max(0,x));
  const smooth=x=>1-(1-clamp(x))**3;
  const pad=n=>String(n).padStart(2,'0');
  const font=(size,weight=650)=>weight+' '+size+'px "PingFang TC","Noto Sans CJK TC","Microsoft JhengHei",system-ui,sans-serif';
  let sheet,request;
  function prepare(src='art/press-sheet.webp'){
    if(request?.src===src)return request.ready;
    const entry=request={src};
    sheet=null;
    entry.ready=(async()=>{
      const img=new Image();
      img.src=src;
      await img.decode();
      if(request!==entry||!img.naturalWidth||img.naturalWidth*2!==img.naturalHeight*3)return false;
      sheet=img;
      return true;
    })().catch(()=>false).then(ok=>{
      if(!ok&&request===entry)request=null; // allow a retry after an offline visit
      return ok;
    });
    return entry.ready;
  }

  // In sheet order: coder, researcher, messenger, chatbot, comic, explorer.
  function subject(text){
    if(/jokebench|humou?r|jokes?|笑話|幽默|笑點|好笑|喜劇|脫口秀|迷因/i.test(text))return 4;
    if(/太空|星球|衛星|宇宙|天文|量子|火星|前沿|探索|未來|突破|立體|遊戲|虛擬實境|3D|spacecraft|quantum|nasa|game/i.test(text))return 5;
    if(/對話|回覆|聊天|語音|聲音|機器人|助理|chat|assistant|voice|robot|gpt/i.test(text))return 3;
    if(/評測|實驗|論文|科學|醫學|健康|診斷|訓練|benchmark|research/i.test(text))return 1;
    if(/社群|論壇|播客|訪談|podcast|social/i.test(text))return 4;
    if(/新聞|發布|推出|公布|宣布|更新|公告|快訊|消息|報導|郵件|通訊|news|release|mail/i.test(text))return 2;
    if(/程式|開源|編碼|開發|原始碼|軟體|除錯|部署|終端機|coding|code|github|python|\b(?:API|SDK|CLI|MCP)\b/i.test(text))return 0;
    if(/代理|語言模型|agent|\bLLMs?\b/i.test(text))return 3;
    if(/研究|分析|測試|拆解|數據|成效|發現/i.test(text))return 1;
  }
  function panel(story={}){
    const topic=subject(story.title);
    if(topic!==undefined)return topic;
    const source=story.id?.split('-')[0]||story.source;
    if(source==='gh'||story.source==='GitHub'){
      return subject(story.points?.find(p=>p.label==='專案簡介')?.text)??0;
    }
    if(source==='research'||/研究論文|arxiv/i.test(story.source))return 1;
    if(source==='hn'||story.source==='Hacker News')return 4;
    return 2;
  }
  function scenePanel(story,index){
    const point=story.points?.[index-1];
    if(!point)return panel(story);
    if(/拆解|統計|評估|研究/.test(point.label))return 1;
    return subject(point.label)??subject(point.text)??panel(story);
  }
  const colors=[
    ['#b7a6ff','#8560ff','#4620b1','#ffa688'],
    ['#8df4ef','#1bbaca','#115387','#b7b1ff'],
    ['#ffbe98','#fa765e','#943660','#ffcb60'],
    ['#b6caff','#638aff','#4223b4','#87e6da']
  ];
  const readingTime=text=>Array.from(text).reduce((n,c)=>n+(c.charCodeAt(0)>255?1:.53),0);
  function timeline(story){
    let time=0;
    return [{label:story.source,text:story.title},...story.points].map(({label,text},i)=>{
      const seconds=story.sceneSeconds?.[i]??Math.round((i?Math.max(4.4,1+readingTime(text)/6.3):Math.max(3.4,.8+readingTime(text)/7))*4)/4;
      const start=time;
      time+=seconds;
      return {start,end:time,label,text};
    });
  }
  const duration=story=>timeline(story).at(-1).end;

  function storyboard(story){
    const scenes=timeline(story);
    return {articleId:story.id,source:story.source,url:story.url,language:'zh-TW',
      automatic:story.automatic,width:W,height:H,duration:scenes.at(-1).end,scenes};
  }

  function lineBreaks(ctx,text,max){
    // Keep a name together when it fits. For long repository slugs, prefer
    // breaking at a separator to splitting a word in half.
    const tokens=(text.match(/(?:\d+ [款筆項則組張人篇種個天倍]|[A-Za-z0-9]+(?:[._/%+#-][A-Za-z0-9]+)*%?|.)[，。、！？；）」：％》〉]*/gu)||[])
      .flatMap(token=>token.length>1&&ctx.measureText(token).width>max?
        token.split(/(?<=[._/+#-])/u):token);
    const lines=[];
    let line='';
    for(const token of tokens){
      if(line&&ctx.measureText(line+token).width>max){
        lines.push(line.trimEnd());
        line='';
      }
      for(const c of token){
        if(line&&ctx.measureText(line+c).width>max){
          lines.push(line.trimEnd());
          line='';
        }
        if(line||c.trim())line+=c;
      }
    }
    if(line)lines.push(line.trimEnd());
    return lines.filter(Boolean);
  }

  // Text measurement is the expensive part of a scene. Keep just one layout
  // per canvas, so a new article never retains the previous article's copy.
  const layouts=new WeakMap();
  function fit(ctx,text,maxWidth,maxHeight,size,weight){
    const last=layouts.get(ctx);
    if(last?.text===text&&last.weight===weight&&last.maxWidth===maxWidth&&last.maxHeight===maxHeight){
      ctx.font=font(last.size,weight);
      return last;
    }
    for(;size>=19;size--){
      ctx.font=font(size,weight);
      const lines=lineBreaks(ctx,text,maxWidth);
      const step=Math.round(size*(weight===800?1.35:1.5));
      if(lines.length*step<=maxHeight){
        const box={text,weight,lines,step,size,maxWidth,maxHeight};
        layouts.set(ctx,box);
        return box;
      }
    }
    throw Error('內容太長，請縮短文字後再試。');
  }

  function gradient(ctx,x,y,x1,y1,...stops){
    const g=ctx.createLinearGradient(x,y,x1,y1);
    stops.forEach((c,i)=>g.addColorStop(i/(stops.length-1),c));
    return g;
  }
  function disk(ctx,x,y,r,fill){
    ctx.beginPath();ctx.arc(x,y,r,0,TAU);
    ctx.fillStyle=fill;ctx.fill();
  }
  function glow(ctx,x,y,r,color){
    const g=ctx.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color);
    g.addColorStop(1,color.slice(0,7)+'00');
    disk(ctx,x,y,r,g);
  }
  function sphere(ctx,x,y,r,p){
    const g=ctx.createRadialGradient(x-r*.43,y-r*.62,0,x,y,r*1.07);
    ['#fff7e8',p[0],p[1],p[2],'#23174b'].forEach((c,i)=>g.addColorStop(i/4,c));
    disk(ctx,x,y,r,g);
  }
  function star(ctx,x,y,r,c){
    ctx.fillStyle=c;
    ctx.beginPath();
    ctx.moveTo(x,y-r);ctx.quadraticCurveTo(x,y,x+r*.76,y);
    ctx.quadraticCurveTo(x,y,x,y+r);ctx.quadraticCurveTo(x,y,x-r*.76,y);
    ctx.quadraticCurveTo(x,y,x,y-r);ctx.fill();
  }

  function planet(ctx,t,p){
    ctx.save();
    ctx.rotate(-.32+.05*Math.sin(t*.74));
    const phi=t*.9+.45;
    function ring(front){
      ctx.save();
      ctx.lineCap='round';
      for(let i=0;i<16;i++){
        const radius=184+i*4.6;
        ctx.lineWidth=i===8?4.8:1.5;
        ctx.strokeStyle=gradient(ctx,-radius,0,radius,0,p[0],p[3],'#e4d7ff',p[1]);
        ctx.globalAlpha*=.24+.56*(1-Math.abs(i-7)/9);
        ctx.beginPath();ctx.ellipse(0,0,radius,radius*.31,0,front?0:Math.PI,front?Math.PI:TAU);
        ctx.stroke();
        ctx.globalAlpha=1;
      }
      if(front===(Math.sin(phi)>0)){
        sphere(ctx,251*Math.cos(phi),79*Math.sin(phi),15,colors[2]);
        glow(ctx,251*Math.cos(phi),79*Math.sin(phi),39,'#ffc98b56');
      }
      ctx.restore();
    }
    ring(false);
    sphere(ctx,0,0,149,p);
    ctx.save();
    ctx.beginPath();ctx.arc(0,0,148,0,TAU);ctx.clip();
    for(let j=0;j<42;j++){
      const y=-154+j*7.6;
      ctx.beginPath();
      ctx.moveTo(-166,y);
      ctx.bezierCurveTo(-79,y+41+8*Math.sin(t+j*.31),66,y+32,166,y-20);
      ctx.lineWidth=1.5+(Math.sin(j*75)+1)*3;
      ctx.strokeStyle=j%3===0?'#2409541c':'#ffd4e027';ctx.stroke();
    }
    ctx.restore();
    ring(true);
    ctx.restore();
  }

  function documents(ctx,t,p){
    for(let k=2;k>=0;k--){
      const lift=Math.sin(t*1.4-.9*k);
      ctx.save();ctx.translate(3+32*k,-18+36*k+lift*12);ctx.rotate(-.19+k*.23);
      ctx.beginPath();ctx.roundRect(-159,-139,306,245,24);
      ctx.fillStyle=gradient(ctx,-140,-139,80,145,...(k?[p[1],p[2]]:['#ffffff','#dbdbff']));
      ctx.fill();ctx.strokeStyle='#ffffff9e';ctx.lineWidth=2;ctx.stroke();
      if(k===0){
        ctx.fillStyle=p[2];ctx.beginPath();ctx.roundRect(-133,-108,256,44,10);ctx.fill();
        for(let j=0;j<4;j++){
          ctx.fillStyle=j===2?p[1]:'#756999';
          ctx.beginPath();ctx.roundRect(-133,-36+j*31,(j===3?159:226-j*8)*smooth(t*3-j*.28),12,6);ctx.fill();
        }
      }
      ctx.restore();
    }
    sphere(ctx,134,52+Math.sin(t*1.8)*8,61,p);
    star(ctx,133,52+Math.sin(t*1.8)*8,32,'#fff');
  }

  function network(ctx,t,p){
    const nodes=Array.from({length:10},(_,j)=>{
      const a=j*TAU/10+t*.3;
      return [202*Math.cos(a),126*Math.sin(a)+31*Math.cos(a*3),10+6*Math.cos(a)];
    });
    for(let i=0;i<nodes.length;i++){
      const [x,y]=nodes[i];
      for(const [a,b] of [[0,0],nodes[(i+1)%10],nodes[(i+4)%10]]){
        ctx.strokeStyle=p[0]+'77';ctx.lineWidth=1.8;ctx.beginPath();
        ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.stroke();
      }
      const r=(t*.55+i*.31)%1;
      disk(ctx,x*r,y*r,4,'#ffffff');
    }
    nodes.forEach(([x,y,r],i)=>sphere(ctx,x,y,r,i%3?p:colors[2]));
    glow(ctx,0,0,128,p[1]+'be');
    sphere(ctx,0,0,65,p);
    star(ctx,0,0,37,'#fff');
  }

  function statistic(ctx,value,age,p){
    const ratio=Number.parseFloat(value)/100;
    ctx.lineCap='round';
    for(let k=0;k<2;k++){
      ctx.strokeStyle=k===0?'#ffffff29':gradient(ctx,-112,100,100,-114,p[1],p[0],p[3]);
      ctx.lineWidth=k===0?24:28;ctx.beginPath();
      const angle=k?Math.min(ratio,1)*smooth(age*.85):1;
      ctx.arc(0,0,150,-TAU/4,TAU*angle-TAU/4);
      ctx.stroke();
    }
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#fff';
    ctx.font=font(74,800);ctx.fillText(value,0,0,246);
  }

  function art(ctx,scene,index,t,age,p){
    ctx.save();
    ctx.translate(360,338+Math.sin(t*1.7)*6);
    const z=.91+smooth(age*1.65)*.09;
    ctx.scale(z,z);
    glow(ctx,0,0,309,p[1]+'4d');
    const pct=scene.text.match(/(?<![\d.−-])\d{1,3}(?:\.\d+)?[%％]/g)||[];
    if(index===0)planet(ctx,t,p);
    else if(pct.length===1&&Number.parseFloat(pct[0])<=100)statistic(ctx,pct[0],age,p);
    else if(index%2)documents(ctx,age,p);
    else network(ctx,t,p);
    ctx.restore();
  }

  const ink='#21192f',paper='#fffbec';
  const crayons=['#ffce32','#6de8ad','#70c7ff','#d9abff','#ff8db4','#ada6ff'];
  function sparkle(ctx,x,y,r,t,c){
    ctx.save();
    ctx.translate(x,y+7*Math.sin(t*2));
    ctx.rotate(.18*Math.sin(t*2.7));
    star(ctx,0,0,r*(1+.15*Math.sin(t*3)),c);
    ctx.lineWidth=4;ctx.strokeStyle=ink;ctx.stroke();
    ctx.restore();
  }

  function picture(ctx,id,t){
    const x=48,y=118,w=624,h=524;
    // Crop from the original square at a fixed aspect ratio, with a gutter to
    // keep neighbouring panel colours out of bilinear image samples.
    const side=sheet.naturalWidth/3,sw=side-6,sh=sw*h/w;
    const sx=id%3*side+3,sy=Math.floor(id/3)*side+3+(sw-sh)*[.18,.44,.3,.09,.05,.15][id];
    ctx.save();
    ctx.beginPath();ctx.roundRect(x+7,y+9,w,h,35);ctx.fillStyle=ink;ctx.fill();
    ctx.beginPath();ctx.roundRect(x,y,w,h,35);ctx.clip();
    ctx.drawImage(sheet,sx,sy,sw,sh,x,y,w,h);
    ctx.restore();
    ctx.lineWidth=6;ctx.strokeStyle=ink;ctx.stroke();
    sparkle(ctx,49,211,39,t,paper);
    sparkle(ctx,83,166,19,t+1,'#ffe351');
    sparkle(ctx,665,468,38,t+2,'#ffe351');
    sparkle(ctx,643,415,18,t+3,paper);
  }

  function callouts(ctx,scene,index,age,t,accent,coverLabel,diagram){
    const label=index?scene.label:coverLabel;
    ctx.save();
    ctx.translate(47,640+(index?22*(1-smooth(age*4)):0));
    ctx.rotate(-.032);
    ctx.font=font(34,800);
    const offset=index?90:26;
    const width=offset+Math.min(420,Math.ceil(ctx.measureText(label).width))+26;
    ctx.lineWidth=5;ctx.strokeStyle=ink;
    ctx.beginPath();ctx.roundRect(5,-33,width,78,17);ctx.fillStyle=ink;ctx.fill();
    ctx.beginPath();ctx.roundRect(0,-39,width,78,17);ctx.fillStyle=accent;ctx.fill();ctx.stroke();
    ctx.fillStyle=ink;ctx.fillText(label,offset,0,420);
    if(index){
      ctx.fillText(pad(index),19,0,47);
      ctx.fillRect(72,-21,4,42);
    }
    ctx.restore();

    // A bubble here would hide the chart's conclusion.
    if(diagram)return;
    // Keep signs and units together. Only repeat a number present in this caption.
    const value=scene.text.match(/(?<![\w.,+−-]|[至到]\s)[+−-]?\d+(?:,\d{3})*(?:\.\d+)?\s*(?:[%％倍]|[萬億]?(?:筆|則(?!可)|款|項|次(?!方)|組|種|張|人|篇|個(?:百分點|月)?|秒|小時|天))(?!\s*[至到～~])/u)?.[0];
    if(value?.length>10)return;
    ctx.save();
    ctx.font=font(48,850);
    const r=value?Math.min(124,24+ctx.measureText(value).width/2):74;
    if(width+2*r>573){ctx.restore();return;}
    ctx.translate(674-r,616+7*Math.sin(2.7*t));
    ctx.rotate(.072+.026*Math.sin(2*t));
    if(!value)ctx.scale(.82,.82);
    ctx.beginPath();
    ctx.ellipse(0,0,r,56,0,Math.PI*1.4,Math.PI*3.22);
    ctx.lineTo(-r*.65,-81);ctx.closePath();
    ctx.lineWidth=5;ctx.strokeStyle=ink;ctx.fillStyle=paper;ctx.fill();ctx.stroke();
    if(value){
      ctx.textAlign='center';ctx.fillStyle=ink;ctx.fillText(value,0,1,2*r-38);
    }else{
      for(let i=-1;i<=1;i++)disk(ctx,32*i,4-15*Math.max(0,Math.cos(t*5-i))**4,10,ink);
    }
    ctx.restore();
  }

  // The same 624 × 524 drawing runs at playback speed and on the MP4 clock.
  // Each comparison is edited with its units, scope and interpretation.
  function chart(ctx,data,age){
    ctx.save();
    ctx.fillStyle='#fffdf6';ctx.fillRect(0,0,624,524);
    for(let x=30;x<624;x+=32)for(let y=22;y<524;y+=32)disk(ctx,x,y,1.8,'#33214514');
    ctx.textBaseline='middle';ctx.textAlign='left';
    ctx.fillStyle=ink;ctx.font=font(36,850);
    ctx.fillText(data.title,36,66,552);
    const max=Math.max(data.a[1],data.b[1]);
    for(const [i,[name,n]] of [data.a,data.b].entries()){
      const y=144+i*137;
      ctx.textAlign='left';ctx.font=font(30,750);ctx.fillStyle=ink;
      ctx.fillText(name,36,y,290);
      ctx.textAlign='right';ctx.font=font(42,850);
      ctx.fillText(n.toLocaleString('en-US')+' '+data.unit,584,y,256);
      ctx.beginPath();ctx.roundRect(38,y+35,546,46,14);ctx.fillStyle='#f0ebdf';ctx.fill();
      const w=546*(n/max)*smooth((age-.22*i)*.94);
      if(w>2){
        ctx.beginPath();ctx.roundRect(38,y+35,w,46,Math.min(14,w/2));
        ctx.fillStyle=i?'#6de8ad':'#ffcf49';ctx.fill();
        ctx.strokeStyle=ink;ctx.lineWidth=4;ctx.stroke();
      }
    }
    ctx.beginPath();ctx.roundRect(30,405,564,79,20);ctx.fillStyle=ink;ctx.fill();
    ctx.fillStyle=paper;ctx.font=font(31,800);ctx.textAlign='center';ctx.fillText(data.note,312,446,516);
    ctx.restore();
  }

  function comic(ctx,story,shots,index,t){
    const scene=shots[index],age=t-scene.start;
    const id=scenePanel(story,index);
    const accent=crayons[id];
    ctx.lineJoin='round';
    ctx.fillStyle=paper;ctx.fillRect(0,0,W,H);
    ctx.save();ctx.translate(75,66);ctx.rotate(t*.28);
    for(let i=0;i<12;i++){
      ctx.rotate(TAU/12);ctx.fillStyle=i%2?ink:accent;
      ctx.beginPath();ctx.roundRect(-4,-28,8,19,3);ctx.fill();
    }
    ctx.restore();
    ctx.textBaseline='middle';ctx.textAlign='left';ctx.fillStyle=ink;
    ctx.font=font(32,800);ctx.fillText('AI Insight Hub',117,66);
    ctx.textAlign='right';ctx.font=font(27,700);ctx.fillText(story.source,670,66,274);
    ctx.textAlign='left';
    if(story.chart?.at===index){
      ctx.save();ctx.translate(48,118);
      ctx.beginPath();ctx.roundRect(0,0,624,524,34);ctx.strokeStyle=ink;ctx.lineWidth=10;ctx.stroke();ctx.clip();
      chart(ctx,story.chart,age);
      ctx.restore();
    }else picture(ctx,id,t);
    callouts(ctx,scene,index,age,t,accent,story.headlineOnly?story.points[0].label:story.kind?'本篇問題':'新知速讀',story.chart?.at===index);

    const box=fit(ctx,scene.text,614,399,index?52:69,index?700:800);
    const top=708+(399-box.lines.length*box.step)/2;
    const progress=clamp(age/(scene.end-scene.start));
    // A highlighter sweeps under the lines in reading order. The entire
    // caption stays visible, including at t=0 and when seeking.
    box.lines.forEach((line,i)=>{
      const y=top+box.step*(i+.5)+(index?16*(1-smooth(age*4)):0);
      const length=ctx.measureText(line).width*smooth(progress*box.lines.length-i);
      ctx.fillStyle=accent;
      ctx.fillRect(52,y+box.size*.24,length,box.size*.25);
      ctx.fillStyle=ink;ctx.fillText(line,53,y,614);
    });

    const disclosure=[story.automatic&&'自動整理',story.narrated&&'AI 合成旁白'].filter(Boolean).join(' · ');
    ctx.font=font(25,650);ctx.fillStyle=ink;ctx.fillText(story.domain||'',52,1152,disclosure?303:614);
    ctx.textAlign='right';ctx.fillText(disclosure,668,1152,291);
    const size=(616-12*(shots.length-1))/shots.length;
    shots.forEach((shot,i)=>{
      const x=52+(size+12)*i;
      ctx.fillStyle='#e4ded3';ctx.fillRect(x,1197,size,12);
      ctx.fillStyle=ink;ctx.fillRect(x,1197,size*clamp((t-shot.start)/(shot.end-shot.start)),12);
    });
  }

  function draw(ctx,story,seconds){
    const shots=timeline(story);
    const t=Math.max(0,Math.min(shots.at(-1).end,seconds));
    let index=shots.findIndex(s=>s.end>t);
    if(index<0)index=shots.length-1;
    const scene=shots[index],age=t-scene.start;
    const p=colors[index%colors.length];
    ctx.save();ctx.scale(ctx.canvas.width/W,ctx.canvas.height/H);
    if(sheet){
      try{comic(ctx,story,shots,index,t);}finally{ctx.restore();}
      return;
    }
    ctx.fillStyle=gradient(ctx,0,0,660,H,'#201946','#101029','#11122d');ctx.fillRect(0,0,W,H);
    glow(ctx,530,223,610,p[2]+'af');
    glow(ctx,-55,1100,425,'#5534b941');
    for(let i=0;i<113;i++){
      const x=((i*239.3)%W+t*3)%W,y=100+((i*199.1)%460);
      ctx.globalAlpha=.14+.55*Math.cos(i+t)**2;
      if(i%17===0)star(ctx,x,y,7+Math.sin(t+i)*3,'#fef2ff');
      else disk(ctx,x,y,1+i%3*.5,'#FFF');
    }
    ctx.globalAlpha=1;
    // The hub's rosette and a chapter rail remain stationary across cuts.
    ctx.save();ctx.translate(73,69);ctx.rotate(.29*t);
    for(let i=0;i<12;i++){
      ctx.rotate(TAU/12);ctx.fillStyle=i%2?p[0]:'#fff';
      ctx.beginPath();ctx.roundRect(-3,-24,6,15,2);ctx.fill();
    }
    ctx.restore();
    ctx.textBaseline='middle';ctx.textAlign='left';ctx.fillStyle='white';
    ctx.font=font(30,800);ctx.fillText('AI Insight Hub',114,70);
    ctx.textAlign='right';ctx.font=font(24);ctx.fillStyle='#d4d1ef';
    ctx.fillText(story.source,664,70,273);
    ctx.textAlign='left';
    art(ctx,scene,index,t,age,p);
    const incoming=index?1-smooth(age*3.7):0;
    ctx.save();
    ctx.translate(0,incoming*30);
    ctx.globalAlpha=1-incoming*.63;
    const label=index?scene.label:'新知速讀';
    ctx.font=font(32,750);
    ctx.fillStyle=p[0];
    ctx.fillText(index?pad(index):'✦',54,601);
    ctx.fillRect(112,599,55,3);
    ctx.fillText(label,188,601,470);
    const box=fit(ctx,scene.text,610,462,index?48:65,index?650:800);
    ctx.fillStyle='#ffffff';
    ctx.textBaseline='middle';
    ctx.textAlign='left';
    box.lines.forEach((line,i)=>{
      ctx.fillText(line,54,649+box.step*(i+.5),610);
    });
    ctx.restore();
    ctx.fillStyle='#bfbedd';ctx.font=font(25,580);ctx.textAlign='left';
    const disclosure=[story.automatic&&'自動整理',story.narrated&&'AI 合成旁白'].filter(Boolean).join(' · ');
    ctx.fillText(story.domain,54,1157,disclosure?302:502);
    if(disclosure){
      ctx.fillStyle='#ebd9ff';ctx.textAlign='right';ctx.fillText(disclosure,666,1157,286);
    }
    const size=(612-10*(shots.length-1))/shots.length;
    shots.forEach((s,i)=>{
      const x=54+(size+10)*i;
      ctx.fillStyle='#ffffff36';ctx.fillRect(x,1204,size,6);
      ctx.fillStyle=colors[i%colors.length][0];ctx.fillRect(x,1204,clamp((t-s.start)/(s.end-s.start))*size,6);
    });
    if(index<shots.length-1&&scene.end-t<.24){
      const r=1-(scene.end-t)/.24;
      ctx.fillStyle=p[1];ctx.globalAlpha=r;
      ctx.beginPath();ctx.moveTo(0,H);ctx.lineTo(0,H-1550*r);ctx.lineTo(W,H-1550*r+262);ctx.lineTo(W,H+262);ctx.fill();
    }
    ctx.restore();
  }
  const api={duration,timeline,storyboard,prepare,panel,scenePanel,chart,draw};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else globalThis.InsightVideoRender=api;
})();
