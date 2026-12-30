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
    const result={articleId:story.id,source:story.source,url:story.url,language:'zh-TW',
      automatic:story.automatic,width:W,height:H,duration:scenes.at(-1).end,scenes};
    if(story.mode){
      Object.assign(result,{mode:story.mode,goal:story.goal,generated:story.generated,quiz:story.quiz,answers:story.answers});
      scenes.forEach((s,i)=>{
        s.visual=i?story.points[i-1].visual:story.visual;
        if(story.chart?.at===i)s.chart=story.chart;
      });
    }
    return result;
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
  // WebKit sometimes skips a whole line when fillText's maxWidth compresses
  // CJK text inside a clipped panel. Scale around the text anchor explicitly.
  function caption(ctx,text,x,y,max){
    const w=ctx.measureText(text).width;
    if(w<=max){ctx.fillText(text,x,y);return}
    ctx.save();ctx.translate(x,y);ctx.scale(max/w,1);
    ctx.fillText(text,0,0);ctx.restore();
  }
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
    caption(ctx,data.title,36,66,552);
    const max=Math.max(data.a[1],data.b[1]);
    for(const [i,[name,n]] of [data.a,data.b].entries()){
      const y=144+i*137;
      ctx.textAlign='left';ctx.font=font(30,750);ctx.fillStyle=ink;
      caption(ctx,name,36,y,290);
      ctx.textAlign='right';ctx.font=font(42,850);
      caption(ctx,n.toLocaleString('en-US')+' '+data.unit,584,y,256);
      ctx.beginPath();ctx.roundRect(38,y+35,546,46,14);ctx.fillStyle='#f0ebdf';ctx.fill();
      const w=546*(n/max)*smooth((age-.22*i)*.94);
      if(w>2){
        ctx.beginPath();ctx.roundRect(38,y+35,w,46,Math.min(14,w/2));
        ctx.fillStyle=i?'#6de8ad':'#ffcf49';ctx.fill();
        ctx.strokeStyle=ink;ctx.lineWidth=4;ctx.stroke();
      }
    }
    ctx.beginPath();ctx.roundRect(30,405,564,79,20);ctx.fillStyle=ink;ctx.fill();
    ctx.fillStyle=paper;ctx.font=font(31,800);ctx.textAlign='center';caption(ctx,data.note,312,446,516);
    ctx.restore();
  }

  // Three captions name objects in a small comic panel. Layout carries the
  // relationship between them; no bar lengths or scores are inferred from copy.
  const palettes=[
    ['#8edcff','#ffe35a','#ff806f','#75e2b3'],
    ['#ffaece','#ffee85','#87dafa','#bb98ff'],
    ['#bfa3fe','#ffba68','#83eabc','#ff93aa'],
    ['#85e5bf','#ffb6db','#ffdd5a','#9db9ff'],
    ['#ffc57a','#a8e9ff','#ff8db1','#b1a0ff'],
    ['#ffe576','#77e3be','#bb9cff','#ff9c70']
  ];
  const symbols=[
      ['scanner',/掃描|條碼|補掃/],
      ['box',/包裝|包裹|貨物|商品|貨品|箱子|另箱|產線|送入|工作量/],
      ['clock',/小時|分鐘|耗時|延遲|速度|計時|省時|時間|加速|更快|\d\s?秒/],
      ['coin',/費用|金額|預算|省錢|價格|付費|成本|收費|\d\s?元/],
      ['shield',/安全|核准|身份|身分|存取|加密|授權|權限|隱私|防護/],
      ['list',/投票|選票|評審|檢查|驗收|清單|待辦|測驗|核對|驗證|審查/],
      ['chip',/記憶體|參數|權重|運算|GPU|CPU|算力|晶片|快取|硬體/i],
      ['audio',/聲音|錄音|旁白|聲線|語音|音訊|音檔|音樂/],
      ['image',/圖片|圖像|影像|影片|相片|照片|視覺|繪圖|像素/],
      ['search',/搜尋|檢索|查詢|尋找|查找|匹配|比對|RAG/i],
      ['code',/軟體|程式|除錯|開發|提交|修復|套件|編譯|指令|API|Git/i],
      ['globe',/世界|網站|瀏覽|網路|網址|全球|跨國|外部/],
      ['chat',/問題|問答|提問|提示|對話|訊息|回覆|答案|回答|聊天|笑點|反轉/],
      ['book',/文件|文章|論文|資料庫|書籍|段落|文字|知識|教材/],
      ['lab',/實驗|變因|測試|試驗|評測|樣本|研究/],
      ['robot',/機器人|助理|模型|代理|LLM|\bAI\b/i],
      ['chart',/比例|數量|衡量|成績|結果|指標|趨勢|表現|提升|評分|數據|統計|相加/]
  ];
  function actorFor(text,fallback){
    return symbols.find(([,rx])=>rx.test(text))?.[0]||fallback;
  }

  // Each drawing has its own local coordinate system, 200 × 200 around (0,0).
  // Hands, light, samples and facial expressions move independently.
  function props(ctx,swatch,t,seed){
    const [sky,sun,pop,mint]=swatch;
    const white='#fffef8';
    function paint(fill,width=6,stroke=ink){
      if(fill){ctx.fillStyle=fill;ctx.fill()}
      if(width){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke()}
    }
    function rect(x,y,w,h,r,fill,line){
      ctx.beginPath();ctx.roundRect(x,y,w,h,r);paint(fill,line);
    }
    function oval(x,y,rx,ry,fill,line){
      ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,TAU);paint(fill,line);
    }
    function line(points,color=ink,width=6,fill){
      ctx.beginPath();ctx.moveTo(points[0],points[1]);
      for(let i=2;i<points.length;i+=2)ctx.lineTo(points[i],points[i+1]);
      if(fill)ctx.closePath();
      paint(fill,width,color);
    }
    function pin(x,y,angle,scale,draw){
      ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale,scale);
      draw();ctx.restore();
    }
    function face(x,y,scale){
      const glance=4*Math.sin(2*t),blink=(t+seed%3)%3.4<.12;
      pin(x,y,0,scale,()=>{
        for(const side of [-1,1]){
          oval(30*side+glance,0,7,blink?2:14,ink,0);
          if(!blink)disk(ctx,30*side+glance-2,-6,3,white);
          oval(side*42,13,9,5,'#ff8196',0);
        }
        ctx.beginPath();ctx.arc(0,7,12,.19*Math.PI,.81*Math.PI);paint(null,5);
      });
    }
    function page(){
      rect(-65,-80,130,160,14,white);
      rect(-50,-61,68,13,6,sun,3);
      for(let i=0;i<4;i++)line([-47,-26+24*i,38-i%2*19,-26+24*i],ink,6);
    }
    function actor(kind,x,y,scale,angle=0){
      const wave=Math.sin(3*t);
      pin(x,y,angle,scale,()=>{
        switch(kind){
          case 'robot':{
            const pivot=7*Math.cos(t*3);
            rect(-39,6,78,68,20,sun);
            rect(-22,43,44,13,5,mint,4);
            for(const s of [-1,1]){
              pin(s*39,41,s*wave*.42,1,()=>{
                rect(s===1?0:-32,-5,32,18,9,pop,5);
                oval(s*31,4,14,16,white,5);
              });
            }
            line([0,-52,pivot,-84]);
            if(seed%3===0)sparkle(ctx,pivot,-81,14,t,sun);
            else if(seed%3===1)oval(pivot,-84,10,10,pop,5);
            else line([pivot-12,-83,pivot,-96,pivot+12,-83,pivot,-70],ink,5,mint);
            rect(-91,-34,182,44,15,pop);
            rect(-76,-61,152,96,34,white);
            rect(-61,-45,122,66,seed%2?25:12,mint,5);
            if(seed%2)line([-48,-28,-38,-36],white,6);
            face(0,-18,.9);
            break;
          }
          case 'code':{
            rect(-81,-69,162,132,17,pop);
            rect(-70,-54,140,102,8,ink,0);
            line([-35,-21,-51,-5,-35,9],mint,8);
            line([32,-21,49,-5,32,9],mint,8);
            line([-11,16,10,-31],sun,8);
            if(t%1<.66)line([45,27,59,27],white,5);
            rect(-95,49,190,25,12,white);rect(-23,50,46,10,4,sun,4);
            break;
          }
          case 'lab':{
            ctx.beginPath();ctx.moveTo(-26,-60);ctx.lineTo(-26,-23);
            ctx.lineTo(-79,44);ctx.quadraticCurveTo(-98,75,-58,76);
            ctx.lineTo(58,76);ctx.quadraticCurveTo(98,75,79,44);
            ctx.lineTo(26,-23);ctx.lineTo(26,-60);ctx.closePath();paint(white);
            ctx.save();ctx.clip();ctx.beginPath();ctx.moveTo(-90,8);
            ctx.bezierCurveTo(-21,24+wave*14,19,-12-wave*14,90,10);
            ctx.lineTo(90,80);ctx.lineTo(-90,80);paint(mint,4);
            for(let i=0;i<5;i++)disk(ctx,-40+i*18,66-(42*t+23*i)%62,4+i%3,white);
            ctx.restore();ctx.strokeStyle=ink;ctx.lineWidth=6;
            rect(-36,-70,72,21,8,sun);
            const rise=(t*.8)%1;
            oval(11+6*wave,-72-rise*23,8-5*rise,8-5*rise,pop,3);
            face(0,31,.65);break;
          }
          case 'book':{
            rect(-89,-56,178,131,12,pop);
            for(const d of [-1,1]){
              ctx.save();ctx.scale(d,1);ctx.beginPath();ctx.moveTo(0,64);
              ctx.quadraticCurveTo(32,41,78,56);ctx.lineTo(78,-67);
              ctx.quadraticCurveTo(38,-82,0,-56);ctx.closePath();paint(white);
              for(let j=0;j<4;j++){
                const yy=j*20-39;
                line([15,yy+6,37,yy,61,yy],j===Math.floor(t*1.4)%4?pop:ink,6);
              }
              ctx.restore();
            }
            line([-55,-73,-55,-33,-42,-43,-29,-33,-29,-73],ink,4,sun);
            break;
          }
          case 'chat':
            rect(-86,-73,146,99,32,pop);
            line([-45,12,-63,46,-15,25],ink,4,pop);
            for(let i=0;i<3;i++)disk(ctx,-53+i*29,-40-5*Math.sin(4*t-i),7,ink);
            rect(-45,-14,133,85,30,white);
            line([26,70,65,87,59,68],ink,5,white);
            face(21,21,.83);break;
          case 'chip':
            for(let d=0;d<4;d++)pin(0,0,d*TAU/4,1,()=>{
              for(let i=0;i<4;i++){
                const px=i*30-45;
                line([px,-57,px,-84],ink,14);
                line([px,-57,px,-84],(i+d)%4===Math.floor(t*4)%4?white:sun,6);
              }
            });
            rect(-66,-66,132,132,13,mint);
            rect(-46,-46,92,92,9,ink,0);
            for(let i=0;i<9;i++)rect(i%3*25-33,Math.floor(i/3)*25-33,17,17,4,
              i===Math.floor(t*7)%9?white:(i+seed)%3?sun:pop,0);
            break;
          case 'search':{
            pin(-15,-4,-.08,.94,page);
            pin(6+12*Math.cos(t*2),-6+10*wave,.07,1,()=>{
              line([22,20,66,62],ink,32);line([22,20,66,62],pop,19);
              oval(-7,-7,52,52,sun);oval(-7,-7,41,41,'#a6eaff',4);
              line([-26,-9,-10,-9,12,-9],ink,8);line([-25,7,0,7],ink,8);
              line([-30,-26,-11,-32],white,7);
            });break;
          }
          case 'chart':
            rect(-86,-75,172,147,21,white);
            for(let j=0;j<3;j++){
              const height=55+19*Math.cos(t*1.7+j);
              rect(-56+41*j,40-height,28,height,6,[sun,pop,mint][j],5);
            }
            line([-61,41,62,41]);line([-57,-51,-21,-51],ink,6);
            break;
          case 'shield':
            ctx.beginPath();ctx.moveTo(0,-87);ctx.lineTo(-75,-60);
            ctx.quadraticCurveTo(-80,45,0,88);ctx.quadraticCurveTo(80,45,75,-60);
            ctx.closePath();paint(mint);ctx.save();ctx.clip();
            ctx.fillStyle=white+'5e';ctx.fillRect(-80,-90,80,180);ctx.restore();
            ctx.beginPath();ctx.arc(0,-9,22,Math.PI,TAU);paint(null,10);
            rect(-37,-12,74,61,12,sun);disk(ctx,0,10,9,ink);line([0,11,0,26]);
            sparkle(ctx,56,-54,18,t,white);break;
          case 'image':
            rect(-88,-69,176,145,13,white);rect(-75,-56,150,105,6,'#a3ddff',4);
            oval(37,-26+wave*5,16,16,sun,4);
            line([-74,30,-27,-27,33,47,-74,47],ink,5,mint);
            line([-16,47,32,5,74,39,74,47],ink,5,pop);
            disk(ctx,54,62,4,ink);disk(ctx,66,62,4,ink);break;
          case 'audio':
            ctx.beginPath();ctx.arc(0,-7,73,Math.PI,TAU);paint(null,27);paint(null,15,sun);
            for(const s of [-1,1])rect(s*73-20,-22,40,79,16,pop);
            for(let j=0;j<5;j++){
              const h=16+38*(.5+.5*Math.sin(5*t-j))*(1-Math.abs(2-j)*.32);
              line([-37+18*j,10-h,-37+18*j,10+h],ink,10);
            }break;
          case 'globe':
            oval(0,0,80,80,'#8de5ff');
            ctx.save();ctx.clip();
            for(let j=0;j<5;j++){
              const phase=t*.45+Math.PI*j/5;
              const x=Math.sin(phase)*106;
              ctx.beginPath();ctx.moveTo(0,-81);ctx.bezierCurveTo(x,-66,x,66,0,81);paint(null,3);
            }
            for(let j=-1;j<=1;j++)line([-83,j*38,83,j*38],ink,3);
            ctx.restore();
            pin(11+15*wave,-10,0,1,()=>{
              oval(0,-22,27,27,pop,5);line([-24,-10,0,27,24,-10],ink,4,pop);
              disk(ctx,0,-22,11,white);
            });break;
          case 'clock':
            rect(-19,-91,38,29,8,sun);oval(0,7,76,76,pop);oval(0,7,62,62,white,4);
            for(let k=0;k<12;k++)pin(0,7,TAU*k/12,1,()=>line([0,-48,0,-53],ink,4));
            line([0,7,28,-4]);pin(0,7,t*2,1,()=>line([0,6,0,-42],ink,5));
            oval(0,7,8,8,sun,4);break;
          case 'scanner':
            rect(-76,-77,152,154,18,white);
            rect(-63,-63,126,96,8,paper,4);
            for(let j=0;j<11;j++){
              const px=j*10-50;
              line([px,-52,px,21],ink,3+(j+seed)%5);
            }
            for(const x of [28,49])disk(ctx,x,55,6,x>28?mint:ink);
            rect(-55,48,48,12,4,sun,4);
            line([-82,-15+wave*35,82,-15+wave*35],'#ff4b56',8);
            line([-82,-15+wave*35,82,-15+wave*35],'#ffdac9',3);
            break;
          case 'box':
            line([-76,-44,0,-79,76,-44,76,46,0,85,-76,46],ink,6,sun);
            line([0,-7,76,-44,76,46,0,85],ink,6,pop);
            line([-76,-44,0,-7,0,85]);
            line([-39,-60,38,-26,38,10],ink,24);
            line([-39,-60,38,-26,38,10],paper,15);
            pin(-41,15,0,.93,()=>{
              ctx.transform(1,.43,0,1,0,0);
              rect(-28,-21,56,42,4,white,3);
              for(let q=0;q<6;q++)line([-20+q*8,-12,-20+q*8,12],ink,2+q%3);
              line([-27,wave*18,27,wave*18],'#ed3f53',4);
            });break;
          case 'coin':
            oval(-15,12,71,71,pop);oval(1,0,75,75,sun);oval(1,0,57,57,'#ffa938',4);
            line([18,-29,-19,-29,-19,-2,19,-2,19,26,-18,26],ink,10);
            line([0,-39,0,36],ink,6);sparkle(ctx,56,-57,21,t,white);break;
          default:
            page();
            pin(38,39,-.08,1,()=>{
              oval(0,0,43,43,mint);
              line([-21,1,-5,17,23,-17],ink,9);
            });
        }
      });
    }
    return {rect,oval,line,pin,actor};
  }

  // Short animated directions are recomputed from the playback clock so that
  // scrubbing, replay, offline rendering and reduced-motion stills agree.
  const artBoards=new WeakMap();
  function board(story,index,visual){
    // Cache only derived metadata, never canvas state, pixels or decoded media.
    const cached=artBoards.get(visual);
    if(cached?.id===story.id&&cached.index===index)return cached;
    const {layout,subject,focus}=visual;
    const words=[visual.a,visual.b,visual.c].map(v=>typeof v==='string'?v.trim():'');
    let seed=0;
    for(const c of String(story.id))seed=(seed*31+c.codePointAt(0))>>>0;
    // Prefer the specific objects mentioned in each step over general emblems.
    const context=actorFor(story.title,'book');
    const roles=words.map((word,i)=>actorFor(word,[context,subject,'list'][i]));
    if(layout==='compare'||layout==='scale'){
      if(!roles.slice(0,2).includes(subject))roles[focus===1?1:0]=subject;
    }else if(!roles.includes(subject)){
      roles[layout==='inspect'?0:1]=subject;
    }
    const view={id:story.id,index,seed,swatch:palettes[seed%palettes.length],
      words,roles,subject,layout,focus:[0,1,2].includes(focus)?focus:1};
    artBoards.set(visual,view);
    return view;
  }
  function illustrate(ctx,story,index,age){
    const visual=index?story.points?.[index-1]?.visual:story.visual;
    if(!visual||typeof visual!=='object')return false;
    const {seed,swatch,words,roles,layout,subject,focus}=board(story,index,visual);
    const [sky,sun,pop,mint]=swatch;
    const t=Math.max(0,age||0),phase=t+(seed%71)/23;
    const {rect,oval,line,pin,actor}=props(ctx,swatch,phase,seed);
    const oscillate=(i,speed=2)=>Math.sin(phase*speed-i*1.3);
    const enter=i=>smooth((t-.12*i)*2.5);
    const height=524,width=624;
    function tag(i,x,y,w,h,size=33){
      const active=i===focus;
      const r=Math.min(22,h*.28);
      rect(x-w/2+4,y-h/2+6,w,h,r,ink,0);
      rect(x-w/2,y-h/2,w,h,r,active?sun:paper,5);
      const text=words[i],max=w-22;
      ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=ink;
      ctx.font=font(size,850);
      const chars=Array.from(text);
      if(h>size*2.2&&ctx.measureText(text).width>max*1.12&&chars.length>1){
        let cut=Math.ceil(chars.length/2);
        // Keep quantities and Latin words together when the other line fits.
        const token=/[A-Za-z0-9.%]/u;
        const goodBreak=chars.findIndex((c,k)=>k>0&&k<chars.length-1&&
          token.test(c)&&!token.test(chars[k-1])&&
          ctx.measureText(chars.slice(0,k).join('')).width<=max*1.12&&
          ctx.measureText(chars.slice(k).join('')).width<=max*1.12);
        if(goodBreak>0)cut=goodBreak;
        caption(ctx,chars.slice(0,cut).join(''),x,y-size*.54,max);
        caption(ctx,chars.slice(cut).join(''),x,y+size*.54,max);
      }else caption(ctx,text,x,y,max);
    }
    function stage(i,x,y,r,kind,tilt=0){
      const selected=i===focus,angle=tilt+.038*oscillate(i);
      const lift=6*oscillate(i,1.45)+10*(1-enter(i));
      oval(x,y+r*.92,r*.62,r*.108,ink+'41',0);
      if(selected){
        const halo=1+.018*oscillate(i,2.7);
        oval(x,y,r*halo,r*halo,paper+'b8',0);
        for(let j=-1;j<=1;j++){
          pin(x,y,(.6+j*.12)*Math.PI,1,()=>line([0,r*1.04,0,r*1.18],ink,6));
        }
      }
      actor(kind,x,y+lift,(r/100)*(.82+.18*enter(i)),angle);
    }
    function beam(x,y,toX,toY,i){
      // Packet follows the same path as the conduit.
      const a=Math.atan2(toY-y,toX-x),w=Math.hypot(toX-x,toY-y);
      pin(x,y,a,1,()=>{
        line([0,0,w,0],ink,19);
        line([0,0,w,0],paper,10);
        const travel=(t*.48-i*.5+1)%1;
        if(travel<.5)oval(w*travel*2,0,11,11,pop,4);
        line([w-17,-15,w,0,w-17,15],ink,7);
      });
    }

    ctx.save();
    try{
      ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip();
      ctx.lineJoin='round';ctx.lineCap='round';
      ctx.fillStyle=sky;ctx.fillRect(0,0,width,height);
      const burstX=layout==='inspect'?161:layout==='sequence'?312:117+focus*195;
      pin(burstX,214,(seed%311)*.031,1,()=>{
        for(let i=0;i<20;i++){
          ctx.rotate(TAU/20);
          line([0,0,-60,810,55,810],null,0,i%2?'#fffdf238':'#fffdf253');
        }
      });
      ctx.beginPath();
      for(let y=10;y<height;y+=26){
        for(let x=9+(y%52<26?0:13);x<width;x+=26){
          const r=1.1+Math.abs(x-312)*.006;
          ctx.moveTo(x+r,y);ctx.arc(x,y,r,0,TAU);
        }
      }
      ctx.fillStyle=ink+'1b';ctx.fill();
      sparkle(ctx,54,58,23,phase,paper);
      sparkle(ctx,577,464,19,phase+.75,sun);

      if(layout==='inspect'){
        // An exploded sketch: follow each pin from the subject to its caption.
        const cx=155,cy=249;
        oval(cx,cy,130,130,paper+'82',0);
        actor(subject,cx-3,cy+5*oscillate(0),1.34,-.115+.045*oscillate(1));
        for(let i=0;i<3;i++){
          const y=102+i*144,px=221+(i===1?39:0),py=cy+(i-1)*78;
          line([px,py,301,y,348,y],ink,6);
          if(i===focus)oval(px,py,19+3*oscillate(i),19+3*oscillate(i),null,3);
          oval(px,py,10,10,i===focus?sun:paper,4);
          tag(i,456+10*(1-enter(i)),y,279,97,35);
        }
        sparkle(ctx,208,61,25,phase+.4,sun);
        sparkle(ctx,89,433,29,phase+.7,paper);
      }else if(layout==='compare'||layout==='scale'){
        const scale=layout==='scale';
        if(scale){
          // Paired specimens on a ruler. Ticks have no numeric legend.
          rect(28,218,568,43,12,paper,5);
          for(let i=0;i<33;i++){
            const x=56+i*16;
            line([x,220,x,i%4?232:244],ink,4);
          }
          const needle=98+(1+Math.sin(phase*1.8))*214;
          line([needle-12,251,needle,233,needle+12,251],ink,4,pop);
        }else{
          line([340,0,624,0,624,524,273,524],null,0,mint+'c4');
          line([340,-10,293,136,329,122,281,333],ink,7);
        }
        for(let i=0;i<2;i++){
          const x=159+i*306;
          stage(i,x,scale?125:155,scale?91:110,roles[i],(i-.5)*.19);
          tag(i,x,scale?321:324,267,87,34);
        }
        if(!scale)sparkle(ctx,310,190,37,phase,sun);
        tag(2,312,425,504,69,37);
      }else if(layout==='sequence'){
        // One continuous route, with a moving dot visiting each checkpoint.
        const xs=[101,523,101],ys=[92,247,402];
        for(let i=0;i<2;i++){
          const y=ys[i],x=xs[i],d=xs[i+1]-x;
          ctx.beginPath();ctx.moveTo(x,y);
          ctx.bezierCurveTo(x,y+155,x+d,y,x+d,y+155);paintPath();
          const u=(t*.29-i*.5+1)%1;
          if(u<.5){
            const p=u*2;
            oval(x+d*p*p*(3-2*p),y+155*(4*p*p*p-6*p*p+3*p),11,11,pop,4);
          }
        }
        for(let i=0;i<3;i++){
          stage(i,xs[i],ys[i],73,roles[i],i===1?.13:-.1);
          tag(i,i===1?234:390,ys[i],380,79,34);
        }
      }else{
        const xs=[106,312,518],ys=[231,137,231];
        beam(167,191,230,154,0);
        beam(392,154,455,191,1);
        for(let i=0;i<3;i++){
          const middle=i===1;
          const top=middle?267:351;
          line([xs[i],ys[i]+(middle?91:81),xs[i],top+12],ink,4);
          stage(i,xs[i],ys[i],middle?100:83,roles[i],(i-1)*.11);
          tag(i,xs[i],top+46,183,93,32);
        }
        sparkle(ctx,318,427,32,phase,pop);
        sparkle(ctx,269,409,14,phase+.8,paper);
        sparkle(ctx,371,422,12,phase+.4,paper);
      }
    }finally{ctx.restore()}
    return true;

    function paintPath(){
      ctx.strokeStyle=ink;ctx.lineWidth=15;ctx.stroke();
      ctx.strokeStyle=paper;ctx.lineWidth=7;ctx.stroke();
    }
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
    const diagram=story.chart?.at===index;
    const illustrated=index?story.points[index-1]?.visual:story.visual;
    if(diagram||illustrated){
      ctx.save();ctx.translate(48,118);
      ctx.beginPath();ctx.roundRect(0,0,624,524,34);ctx.strokeStyle=ink;ctx.lineWidth=10;ctx.stroke();ctx.clip();
      if(diagram)chart(ctx,story.chart,age);
      else if(index===story.quizStart&&story.answers){
        ctx.fillStyle=accent;ctx.fillRect(0,0,624,524);
        const three=story.answers.length===3;
        ctx.fillStyle=ink;ctx.font=font(three?39:46,850);ctx.textAlign='center';
        ctx.fillText('你會選哪一個？',312,three?56:94);
        story.answers.forEach((option,i)=>{
          const y=three?97+i*124:157+i*149,h=three?108:124;
          ctx.beginPath();ctx.roundRect(28,y,568,h,24);ctx.fillStyle=paper;ctx.fill();
          ctx.strokeStyle=ink;ctx.lineWidth=5;ctx.stroke();
          ctx.fillStyle=ink;ctx.font=font(39,800);
          ctx.fillText('ABC'[i],78,y+h/2);
          const lines=fit(ctx,option,432,h-12,three?33:38,750);
          lines.lines.forEach((line,n)=>ctx.fillText(line,343,y+h/2+(n-(lines.lines.length-1)/2)*lines.step,432));
        });
        ctx.fillStyle=ink;ctx.fillRect(38,470,548*(1-clamp(age/(scene.end-scene.start))),10);
      }else illustrate(ctx,story,index,age);
      ctx.restore();
    }else picture(ctx,id,t);
    callouts(ctx,scene,index,age,t,accent,story.headlineOnly?story.points[0].label:story.kind?'本篇問題':'新知速讀',diagram||illustrated);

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
    if(sheet||story.chart?.at===index||(index?story.points[index-1]?.visual:story.visual)){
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
  const api={duration,timeline,storyboard,prepare,panel,scenePanel,chart,illustrate,draw};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else globalThis.InsightVideoRender=api;
})();
