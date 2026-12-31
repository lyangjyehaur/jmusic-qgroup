export function MusicLevelIcon({level}:{level:number}) {
  return <svg aria-hidden="true" width="34" height="7" viewBox="0 0 34 7">
    {[1,2,3,4].map(step=>
      <circle key={step} cx={3.5+(step-1)*9} cy={3.5} r={3} stroke="currentColor"
        strokeOpacity={step<=level?1:0.45} fill={step<=level?'currentColor':'none'}/>
    )}
  </svg>;
}
