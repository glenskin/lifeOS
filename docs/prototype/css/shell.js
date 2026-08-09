/* Общая оболочка: рельс навигации, миниатюры треугольников, вкладки */
(function(){
  const NAV = [
    ['·','Обзор',[
      ['map.html','Карта системы',''],
    ]],
    ['Ω','Уровень Ω',[
      ['omega.html','Главная цель',''],
      ['directives.html','Директивы','7'],
      ['errors.html','Анализ ошибок','3'],
    ]],
    ['α','Уровень α',[
      ['goals.html','Цели','4/5'],
      ['programs.html','Программы','5'],
      ['goal.html','Карточка цели',''],
      ['events.html','События','3'],
      ['contacts.html','Контакты','11'],
      ['systems.html','Внешние системы','4'],
    ]],
    ['β','Уровень β',[
      ['index.html','Сегодня',''],
      ['rhythms.html','Режим и циклы',''],
      ['development.html','Развитие',''],
      ['points.html','Баллы',''],
    ]],
    ['₽','Ресурсы',[
      ['finance.html','Финансовый прогноз','1-е'],
      ['inventory.html','Инвентарь','14'],
    ]],
    ['·','Циклы',[
      ['review.html','Еженедельный обзор','вс'],
    ]],
  ];

  function rail(){
    const here = location.pathname.split('/').pop() || 'index.html';
    let h = `<div class="brand"><div class="n">СУС</div><div class="v">v2.1 · демо</div></div>`;
    for(const [g,title,items] of NAV){
      h += `<div class="lvl">${title}</div><nav>`;
      for(const [href,label,ct] of items){
        h += `<a href="${href}" class="${href===here?'on':''}"><span class="g">${g}</span>${label}`+
             (ct?`<span class="ct">${ct}</span>`:'')+`</a>`;
      }
      h += `</nav>`;
    }
    h += `<div class="foot">
      <div class="mode-l">Режим · контекст</div>
      <select class="mode" id="mode">
        <option>Суперпользователь · своя система</option>
        <option>Автоматизатор · своя система</option>
        <option>Создатель · своя система</option>
        <option>Суперпользователь · наёмный труд</option>
        <option>Автоматизатор · наёмный труд</option>
      </select>
      <div class="note" style="margin-top:10px;font-size:11.5px" id="mode-note">Глубина по умолчанию: 0 · готовые решения</div>
    </div>`;
    const a = document.createElement('aside');
    a.className='rail'; a.innerHTML=h;
    document.body.prepend(a);

    const notes = {
      'Суперпользователь':'Глубина по умолчанию: 0 · готовые решения',
      'Автоматизатор':'Глубина по умолчанию: 1 · сектора',
      'Создатель':'Глубина по умолчанию: 2 · прецизионность',
    };
    const sel = document.getElementById('mode');
    sel.addEventListener('change', e=>{
      const role = e.target.value.split(' · ')[0];
      const ctx  = e.target.value.split(' · ')[1];
      let t = notes[role];
      if(ctx==='наёмный труд' && role==='Создатель') t='Недоступно: архитектура не твоя';
      document.getElementById('mode-note').textContent = t;
    });
  }

  /* Поле сот: ячейка = операция, группа = чек-поинт */
  function hexes(el){
    var mini = el.classList.contains('cells-mini');
    var r = mini ? 4.2 : 15;
    var dx = Math.sqrt(3)*r, dy = 1.5*r;
    var groups = (el.dataset.groups || ((el.dataset.cp||3)+':'+(el.dataset.done||0)))
      .split(',').map(function(g){var p=g.split(':');return {n:+p[0], d:+p[1], w:+(p[2]||0), c:+(p[3]||0)};});
    var gapx = mini ? dx*0.9 : dx*1.6, pad = mini ? 2 : 14;
    var cells = [], ox = pad, maxx = 0, maxy = 0;
    groups.forEach(function(g){
      var per = Math.ceil(g.n/2), i=0, gw=0;
      for(var row=0; row<2 && i<g.n; row++){
        var cnt = row===0 ? per : g.n-per;
        for(var k=0;k<cnt;k++,i++){
          var cx = ox + k*dx + (row?dx/2:0) + r;
          var cy = pad + r + row*dy;
          var st = i<g.d ? 'done' : (i<g.d+g.w ? 'wait' : (i<g.d+g.w+g.c ? 'contact' : 'todo'));
          cells.push([cx,cy,st]);
          gw = Math.max(gw, cx+r); maxy = Math.max(maxy, cy+r);
        }
      }
      ox = gw + gapx; maxx = gw;
    });
    var W = maxx+pad, H = maxy+pad;
    var s = '<svg viewBox="0 0 '+W.toFixed(1)+' '+H.toFixed(1)+'" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Прогресс цели по операциям">';
    cells.forEach(function(c){
      var x=c[0], y=c[1], st=c[2], a=r*0.866, b=r*0.5;
      var pts=[[x,y-r],[x-a,y-b],[x-a,y+b],[x,y+r],[x+a,y+b],[x+a,y-b]]
        .map(function(p){return p[0].toFixed(1)+','+p[1].toFixed(1);}).join(' ');
      var fill = st==='done' ? '#c9a227' : 'none';
      var stroke = (st==='done'||st==='wait') ? '#c9a227' : '#2c333c';
      var dash = st==='wait' ? ' stroke-dasharray="2.5 2.5"' : '';
      s += '<polygon points="'+pts+'" fill="'+fill+'" fill-opacity="'+(st==='done'?0.85:0)+'" stroke="'+stroke+'" stroke-width="'+(mini?0.7:1)+'"'+dash+'/>';
      if(st==='contact') s += '<circle cx="'+x.toFixed(1)+'" cy="'+y.toFixed(1)+'" r="'+(r*0.2).toFixed(1)+'" fill="#5e666f"/>';
    });
    el.innerHTML = s + '</svg>';
  }

  function tabs(){
    document.querySelectorAll('[data-tabs]').forEach(box=>{
      const btns=[...box.querySelectorAll('button')];
      btns.forEach(b=>b.addEventListener('click',()=>{
        btns.forEach(x=>x.setAttribute('aria-selected',x===b));
        document.querySelectorAll('.pane[data-group="'+box.dataset.tabs+'"]')
          .forEach(p=>p.hidden = p.dataset.pane!==b.dataset.pane);
      }));
    });
  }

  document.addEventListener('DOMContentLoaded',()=>{
    rail(); tabs();
    document.querySelectorAll('.cells-mini,.cells-big').forEach(hexes);
  });
  window.SUS = {hexes};
})();
