/* 인쇄 창의 시계 */
onmessage = e => setTimeout(() => postMessage(e.data[0]), e.data[1]);
