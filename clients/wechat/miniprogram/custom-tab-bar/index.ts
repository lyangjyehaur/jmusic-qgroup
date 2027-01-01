Component({
 data:{selected:0,tabs:[{path:'/pages/index/index',text:'活动',icon:'calendar'},{path:'/pages/interests/interests',text:'兴趣',icon:'music'},{path:'/pages/people/people',text:'同好',icon:'people'},{path:'/pages/mine/mine',text:'我的',icon:'person'}]},
 methods:{select(e:WechatMiniprogram.TouchEvent){const index=Number(e.currentTarget.dataset.index),tab=this.data.tabs[index];if(tab&&index!==this.data.selected)wx.switchTab({url:tab.path})}},
})
