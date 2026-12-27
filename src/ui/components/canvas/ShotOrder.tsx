import type {DragEvent} from 'react';

// Use the actual edge id, not a node id. A clip may occur several times in a cut.
const format='application/x-metaontic-order';
export function orderProps(ids:string[],index:number,move:(id:string,delta:number)=>void,disabled:boolean){
  if(disabled)return {};
  return {
    draggable:true,
    onDragStart:(event:DragEvent)=>{
      event.stopPropagation();
      event.dataTransfer.setData(format,ids[index]);
      event.dataTransfer.effectAllowed='move';
    },
    onDragOver:(event:DragEvent<HTMLElement>)=>{
      if(!event.dataTransfer.types.includes(format))return;
      event.preventDefault();event.stopPropagation();
      event.currentTarget.dataset.drop='true';
    },
    onDragLeave:(event:DragEvent<HTMLElement>)=>{delete event.currentTarget.dataset.drop;},
    onDragEnd:(event:DragEvent<HTMLElement>)=>{delete event.currentTarget.dataset.drop;},
    onDrop:(event:DragEvent<HTMLElement>)=>{
      delete event.currentTarget.dataset.drop;
      if(!event.dataTransfer.types.includes(format))return;
      event.preventDefault();event.stopPropagation();
      const id=event.dataTransfer.getData(format);
      const from=ids.indexOf(id);
      if(from>=0&&from!==index)move(id,index-from);
    },
  };
}
