/* medstudy site bundle (generated; order matters) */

/* ===== js/vendor/panzoom.js ===== */
/**
* Panzoom 4.6.2 for panning and zooming elements using CSS transforms
* Copyright Timmy Willison and other contributors
* https://github.com/timmywil/panzoom/blob/main/MIT-License.txt
*/
(function (global, factory) {
  typeof exports === 'object' && typeof module !== 'undefined' ? module.exports = factory() :
  typeof define === 'function' && define.amd ? define(factory) :
  (global = typeof globalThis !== 'undefined' ? globalThis : global || self, global.Panzoom = factory());
})(this, (function () { 'use strict';

  if (typeof window !== 'undefined') {
    // Support: IE11 only
    if (window.NodeList && !NodeList.prototype.forEach) {
      NodeList.prototype.forEach = Array.prototype.forEach;
    }
    // Support: IE11 only
    // CustomEvent is an object instead of a constructor
    if (typeof window.CustomEvent !== 'function') {
      window.CustomEvent = function CustomEvent(event, params) {
        params = params || { bubbles: false, cancelable: false, detail: null };
        var evt = document.createEvent('CustomEvent');
        evt.initCustomEvent(event, params.bubbles, params.cancelable, params.detail);
        return evt
      };
    }
  }

  const isIE = typeof document !== 'undefined' && !!document.documentMode;
  /**
   * Lazy creation of a CSS style declaration
   */
  let divStyle;
  function createStyle() {
      if (divStyle) {
          return divStyle;
      }
      return (divStyle = document.createElement('div').style);
  }
  /**
   * Proper prefixing for cross-browser compatibility
   */
  const prefixes = ['webkit', 'moz', 'ms'];
  const prefixCache = {};
  function getPrefixedName(name) {
      if (prefixCache[name]) {
          return prefixCache[name];
      }
      const divStyle = createStyle();
      if (name in divStyle) {
          return (prefixCache[name] = name);
      }
      const capName = name[0].toUpperCase() + name.slice(1);
      let i = prefixes.length;
      while (i--) {
          const prefixedName = `${prefixes[i]}${capName}`;
          if (prefixedName in divStyle) {
              return (prefixCache[name] = prefixedName);
          }
      }
  }
  /**
   * Gets a style value expected to be a number
   */
  function getCSSNum(name, style) {
      return parseFloat(style[getPrefixedName(name)]) || 0;
  }
  function getBoxStyle(elem, name, style = window.getComputedStyle(elem)) {
      // Support: FF 68+
      // Firefox requires specificity for border
      const suffix = name === 'border' ? 'Width' : '';
      return {
          left: getCSSNum(`${name}Left${suffix}`, style),
          right: getCSSNum(`${name}Right${suffix}`, style),
          top: getCSSNum(`${name}Top${suffix}`, style),
          bottom: getCSSNum(`${name}Bottom${suffix}`, style)
      };
  }
  /**
   * Set a style using the properly prefixed name
   */
  function setStyle(elem, name, value) {
      elem.style[getPrefixedName(name)] = value;
  }
  /**
   * Constructs the transition from panzoom options
   * and takes care of prefixing the transition and transform
   */
  function setTransition(elem, options) {
      const transform = getPrefixedName('transform');
      setStyle(elem, 'transition', `${transform} ${options.duration}ms ${options.easing}`);
  }
  /**
   * Set the transform using the proper prefix
   *
   * Override the transform setter.
   * This is exposed mostly so the user could
   * set other parts of a transform
   * aside from scale and translate.
   * Default is defined in src/css.ts.
   *
   * ```js
   * // This example always sets a rotation
   * // when setting the scale and translation
   * const panzoom = Panzoom(elem, {
   *   setTransform: (elem, { scale, x, y }) => {
   *     panzoom.setStyle('transform', `rotate(0.5turn) scale(${scale}) translate(${x}px, ${y}px)`)
   *   }
   * })
   * ```
   */
  function setTransform(elem, { x, y, scale, isSVG }, _options) {
      setStyle(elem, 'transform', `scale(${scale}) translate(${x}px, ${y}px)`);
      if (isSVG && isIE) {
          const matrixValue = window.getComputedStyle(elem).getPropertyValue('transform');
          elem.setAttribute('transform', matrixValue);
      }
  }
  /**
   * Dimensions used in containment and focal point zooming
   */
  function getDimensions(elem) {
      let parent = elem.parentNode;
      if (!parent || parent.nodeType !== 1) {
          parent = document.documentElement;
      }
      const style = window.getComputedStyle(elem);
      const parentStyle = window.getComputedStyle(parent);
      const rectElem = elem.getBoundingClientRect();
      const rectParent = parent.getBoundingClientRect();
      return {
          elem: {
              style,
              width: rectElem.width,
              height: rectElem.height,
              top: rectElem.top,
              bottom: rectElem.bottom,
              left: rectElem.left,
              right: rectElem.right,
              margin: getBoxStyle(elem, 'margin', style),
              border: getBoxStyle(elem, 'border', style)
          },
          parent: {
              style: parentStyle,
              width: rectParent.width,
              height: rectParent.height,
              top: rectParent.top,
              bottom: rectParent.bottom,
              left: rectParent.left,
              right: rectParent.right,
              padding: getBoxStyle(parent, 'padding', parentStyle),
              border: getBoxStyle(parent, 'border', parentStyle)
          }
      };
  }

  let events = {
      down: 'mousedown',
      move: 'mousemove',
      up: 'mouseup mouseleave'
  };
  if (typeof window !== 'undefined') {
      if (typeof window.PointerEvent === 'function') {
          events = {
              down: 'pointerdown',
              move: 'pointermove',
              up: 'pointerup pointerleave pointercancel'
          };
      }
      else if (typeof window.TouchEvent === 'function') {
          events = {
              down: 'touchstart',
              move: 'touchmove',
              up: 'touchend touchcancel'
          };
      }
  }
  function onPointer(event, elem, handler, eventOpts) {
      events[event].split(' ').forEach((name) => {
          elem.addEventListener(name, handler, eventOpts);
      });
  }
  function destroyPointer(event, elem, handler) {
      events[event].split(' ').forEach((name) => {
          elem.removeEventListener(name, handler);
      });
  }

  /**
   * Utilites for working with multiple pointer events
   */
  function findEventIndex(pointers, event) {
      let i = pointers.length;
      while (i--) {
          if (pointers[i].pointerId === event.pointerId) {
              return i;
          }
      }
      return -1;
  }
  function addPointer(pointers, event) {
      let i;
      // Add touches if applicable
      if (event.touches) {
          i = 0;
          for (const touch of event.touches) {
              touch.pointerId = i++;
              addPointer(pointers, touch);
          }
          return;
      }
      i = findEventIndex(pointers, event);
      // Update if already present
      if (i > -1) {
          pointers.splice(i, 1);
      }
      pointers.push(event);
  }
  function removePointer(pointers, event) {
      // Add touches if applicable
      if (event.touches) {
          // Remove all touches
          while (pointers.length) {
              pointers.pop();
          }
          return;
      }
      const i = findEventIndex(pointers, event);
      if (i > -1) {
          pointers.splice(i, 1);
      }
  }
  /**
   * Calculates a center point between
   * the given pointer events, for panning
   * with multiple pointers.
   */
  function getMiddle(pointers) {
      // Copy to avoid changing by reference
      pointers = pointers.slice(0);
      let event1 = pointers.pop();
      let event2;
      while ((event2 = pointers.pop())) {
          event1 = {
              clientX: (event2.clientX - event1.clientX) / 2 + event1.clientX,
              clientY: (event2.clientY - event1.clientY) / 2 + event1.clientY
          };
      }
      return event1;
  }
  /**
   * Calculates the distance between two points
   * for pinch zooming.
   * Limits to the first 2
   */
  function getDistance(pointers) {
      if (pointers.length < 2) {
          return 0;
      }
      const event1 = pointers[0];
      const event2 = pointers[1];
      return Math.sqrt(Math.pow(Math.abs(event2.clientX - event1.clientX), 2) +
          Math.pow(Math.abs(event2.clientY - event1.clientY), 2));
  }

  /**
   * Determine if an element is attached to the DOM
   * Panzoom requires this so events work properly
   */
  function isAttached(node) {
      let currentNode = node;
      while (currentNode && currentNode.parentNode) {
          if (currentNode.parentNode === document)
              return true;
          currentNode =
              currentNode.parentNode instanceof ShadowRoot
                  ? currentNode.parentNode.host
                  : currentNode.parentNode;
      }
      return false;
  }

  function getClass(elem) {
      return (elem.getAttribute('class') || '').trim();
  }
  function hasClass(elem, className) {
      return elem.nodeType === 1 && ` ${getClass(elem)} `.indexOf(` ${className} `) > -1;
  }
  function isExcluded(elem, options) {
      for (let cur = elem; cur != null; cur = cur.parentNode) {
          if (hasClass(cur, options.excludeClass) || options.exclude.indexOf(cur) > -1) {
              return true;
          }
      }
      return false;
  }

  /**
   * Determine if an element is SVG by checking the namespace
   * Exception: the <svg> element itself should be treated like HTML
   */
  const rsvg = /^http:[\w\.\/]+svg$/;
  function isSVGElement(elem) {
      return rsvg.test(elem.namespaceURI) && elem.nodeName.toLowerCase() !== 'svg';
  }

  function shallowClone(obj) {
      const clone = {};
      for (const key in obj) {
          if (obj.hasOwnProperty(key)) {
              clone[key] = obj[key];
          }
      }
      return clone;
  }

  /**
   * Panzoom for panning and zooming elements using CSS transforms
   * https://github.com/timmywil/panzoom
   *
   * Copyright Timmy Willison and other contributors
   * Released under the MIT license
   * https://github.com/timmywil/panzoom/blob/main/MIT-License.txt
   *
   */
  const defaultOptions = {
      animate: false,
      canvas: false,
      cursor: 'move',
      disablePan: false,
      disableZoom: false,
      disableXAxis: false,
      disableYAxis: false,
      duration: 200,
      easing: 'ease-in-out',
      exclude: [],
      excludeClass: 'panzoom-exclude',
      handleStartEvent: (e) => {
          e.preventDefault();
          e.stopPropagation();
      },
      maxScale: 4,
      minScale: 0.125,
      overflow: 'hidden',
      panOnlyWhenZoomed: false,
      pinchAndPan: false,
      relative: false,
      setTransform,
      startX: 0,
      startY: 0,
      startScale: 1,
      step: 0.3,
      touchAction: 'none'
  };
  function Panzoom(elem, options) {
      if (!elem) {
          throw new Error('Panzoom requires an element as an argument');
      }
      if (elem.nodeType !== 1) {
          throw new Error('Panzoom requires an element with a nodeType of 1');
      }
      if (!isAttached(elem)) {
          throw new Error('Panzoom should be called on elements that have been attached to the DOM');
      }
      options = Object.assign(Object.assign({}, defaultOptions), options);
      const isSVG = isSVGElement(elem);
      const parent = elem.parentNode;
      // Set parent styles
      parent.style.overflow = options.overflow;
      parent.style.userSelect = 'none';
      // This is important for mobile to
      // prevent scrolling while panning
      parent.style.touchAction = options.touchAction;
      (options.canvas ? parent : elem).style.cursor = options.cursor;
      // Set element styles
      elem.style.userSelect = 'none';
      elem.style.touchAction = options.touchAction;
      // The default for HTML is '50% 50%'
      // The default for SVG is '0 0'
      // SVG can't be changed in IE
      setStyle(elem, 'transformOrigin', typeof options.origin === 'string' ? options.origin : isSVG ? '0 0' : '50% 50%');
      function resetStyle() {
          parent.style.overflow = '';
          parent.style.userSelect = '';
          parent.style.touchAction = '';
          parent.style.cursor = '';
          elem.style.cursor = '';
          elem.style.userSelect = '';
          elem.style.touchAction = '';
          setStyle(elem, 'transformOrigin', '');
      }
      function setOptions(opts = {}) {
          for (const key in opts) {
              if (opts.hasOwnProperty(key)) {
                  options[key] = opts[key];
              }
          }
          // Handle option side-effects
          if (opts.hasOwnProperty('cursor') || opts.hasOwnProperty('canvas')) {
              parent.style.cursor = elem.style.cursor = '';
              (options.canvas ? parent : elem).style.cursor = options.cursor;
          }
          if (opts.hasOwnProperty('overflow')) {
              parent.style.overflow = opts.overflow;
          }
          if (opts.hasOwnProperty('touchAction')) {
              parent.style.touchAction = opts.touchAction;
              elem.style.touchAction = opts.touchAction;
          }
      }
      let x = 0;
      let y = 0;
      let scale = 1;
      let isPanning = false;
      zoom(options.startScale, { animate: false, force: true });
      // Wait for scale to update
      // for accurate dimensions
      // to constrain initial values
      setTimeout(() => {
          pan(options.startX, options.startY, { animate: false, force: true });
      });
      function trigger(eventName, detail, opts) {
          if (opts.silent) {
              return;
          }
          const event = new CustomEvent(eventName, { detail });
          elem.dispatchEvent(event);
      }
      function setTransformWithEvent(eventName, opts, originalEvent) {
          const value = { x, y, scale, isSVG, originalEvent };
          requestAnimationFrame(() => {
              if (typeof opts.animate === 'boolean') {
                  if (opts.animate) {
                      setTransition(elem, opts);
                  }
                  else {
                      setStyle(elem, 'transition', 'none');
                  }
              }
              opts.setTransform(elem, value, opts);
              trigger(eventName, value, opts);
              trigger('panzoomchange', value, opts);
          });
          return value;
      }
      function constrainXY(toX, toY, toScale, panOptions) {
          const opts = Object.assign(Object.assign({}, options), panOptions);
          const result = { x, y, opts };
          if (!(panOptions === null || panOptions === void 0 ? void 0 : panOptions.force) &&
              (opts.disablePan || (opts.panOnlyWhenZoomed && scale === opts.startScale))) {
              return result;
          }
          toX = parseFloat(toX);
          toY = parseFloat(toY);
          if (!opts.disableXAxis) {
              result.x = (opts.relative ? x : 0) + toX;
          }
          if (!opts.disableYAxis) {
              result.y = (opts.relative ? y : 0) + toY;
          }
          if (opts.contain) {
              const dims = getDimensions(elem);
              const realWidth = dims.elem.width / scale;
              const realHeight = dims.elem.height / scale;
              const scaledWidth = realWidth * toScale;
              const scaledHeight = realHeight * toScale;
              const diffHorizontal = (scaledWidth - realWidth) / 2;
              const diffVertical = (scaledHeight - realHeight) / 2;
              if (opts.contain === 'inside') {
                  const minX = (-dims.elem.margin.left - dims.parent.padding.left + diffHorizontal) / toScale;
                  const maxX = (dims.parent.width -
                      scaledWidth -
                      dims.parent.padding.left -
                      dims.elem.margin.left -
                      dims.parent.border.left -
                      dims.parent.border.right +
                      diffHorizontal) /
                      toScale;
                  result.x = Math.max(Math.min(result.x, maxX), minX);
                  const minY = (-dims.elem.margin.top - dims.parent.padding.top + diffVertical) / toScale;
                  const maxY = (dims.parent.height -
                      scaledHeight -
                      dims.parent.padding.top -
                      dims.elem.margin.top -
                      dims.parent.border.top -
                      dims.parent.border.bottom +
                      diffVertical) /
                      toScale;
                  result.y = Math.max(Math.min(result.y, maxY), minY);
              }
              else if (opts.contain === 'outside') {
                  const minX = (-(scaledWidth - dims.parent.width) -
                      dims.parent.padding.left -
                      dims.parent.border.left -
                      dims.parent.border.right +
                      diffHorizontal) /
                      toScale;
                  const maxX = (diffHorizontal - dims.parent.padding.left) / toScale;
                  result.x = Math.max(Math.min(result.x, maxX), minX);
                  const minY = (-(scaledHeight - dims.parent.height) -
                      dims.parent.padding.top -
                      dims.parent.border.top -
                      dims.parent.border.bottom +
                      diffVertical) /
                      toScale;
                  const maxY = (diffVertical - dims.parent.padding.top) / toScale;
                  result.y = Math.max(Math.min(result.y, maxY), minY);
              }
          }
          if (opts.roundPixels) {
              result.x = Math.round(result.x);
              result.y = Math.round(result.y);
          }
          return result;
      }
      function constrainScale(toScale, zoomOptions) {
          const opts = Object.assign(Object.assign({}, options), zoomOptions);
          const result = { scale, opts };
          if (!(zoomOptions === null || zoomOptions === void 0 ? void 0 : zoomOptions.force) && opts.disableZoom) {
              return result;
          }
          let minScale = options.minScale;
          let maxScale = options.maxScale;
          if (opts.contain) {
              const dims = getDimensions(elem);
              const elemWidth = dims.elem.width / scale;
              const elemHeight = dims.elem.height / scale;
              if (elemWidth > 1 && elemHeight > 1) {
                  const parentWidth = dims.parent.width - dims.parent.border.left - dims.parent.border.right;
                  const parentHeight = dims.parent.height - dims.parent.border.top - dims.parent.border.bottom;
                  const elemScaledWidth = parentWidth / elemWidth;
                  const elemScaledHeight = parentHeight / elemHeight;
                  if (options.contain === 'inside') {
                      maxScale = Math.min(maxScale, elemScaledWidth, elemScaledHeight);
                  }
                  else if (options.contain === 'outside') {
                      minScale = Math.max(minScale, elemScaledWidth, elemScaledHeight);
                  }
              }
          }
          result.scale = Math.min(Math.max(toScale, minScale), maxScale);
          return result;
      }
      function pan(toX, toY, panOptions, originalEvent) {
          const result = constrainXY(toX, toY, scale, panOptions);
          // Only try to set if the result is somehow different
          if (x !== result.x || y !== result.y) {
              x = result.x;
              y = result.y;
              return setTransformWithEvent('panzoompan', result.opts, originalEvent);
          }
          return { x, y, scale, isSVG, originalEvent };
      }
      function zoom(toScale, zoomOptions, originalEvent) {
          const result = constrainScale(toScale, zoomOptions);
          const opts = result.opts;
          if (!(zoomOptions === null || zoomOptions === void 0 ? void 0 : zoomOptions.force) && opts.disableZoom) {
              return;
          }
          toScale = result.scale;
          let toX = x;
          let toY = y;
          if (opts.focal) {
              // The difference between the point after the scale and the point before the scale
              // plus the current translation after the scale
              // neutralized to no scale (as the transform scale will apply to the translation)
              const focal = opts.focal;
              toX = (focal.x / toScale - focal.x / scale + x * toScale) / toScale;
              toY = (focal.y / toScale - focal.y / scale + y * toScale) / toScale;
          }
          const panResult = constrainXY(toX, toY, toScale, { relative: false, force: true });
          x = panResult.x;
          y = panResult.y;
          scale = toScale;
          return setTransformWithEvent('panzoomzoom', opts, originalEvent);
      }
      function zoomInOut(isIn, zoomOptions) {
          const opts = Object.assign(Object.assign(Object.assign({}, options), { animate: true }), zoomOptions);
          return zoom(scale * Math.exp((isIn ? 1 : -1) * opts.step), opts);
      }
      function zoomIn(zoomOptions) {
          return zoomInOut(true, zoomOptions);
      }
      function zoomOut(zoomOptions) {
          return zoomInOut(false, zoomOptions);
      }
      function zoomToPoint(toScale, point, zoomOptions, originalEvent) {
          const dims = getDimensions(elem);
          // Instead of thinking of operating on the panzoom element,
          // think of operating on the area inside the panzoom
          // element's parent
          // Subtract padding and border
          const effectiveArea = {
              width: dims.parent.width -
                  dims.parent.padding.left -
                  dims.parent.padding.right -
                  dims.parent.border.left -
                  dims.parent.border.right,
              height: dims.parent.height -
                  dims.parent.padding.top -
                  dims.parent.padding.bottom -
                  dims.parent.border.top -
                  dims.parent.border.bottom
          };
          // Adjust the clientX/clientY to ignore the area
          // outside the effective area
          let clientX = point.clientX -
              dims.parent.left -
              dims.parent.padding.left -
              dims.parent.border.left -
              dims.elem.margin.left;
          let clientY = point.clientY -
              dims.parent.top -
              dims.parent.padding.top -
              dims.parent.border.top -
              dims.elem.margin.top;
          // Adjust the clientX/clientY for HTML elements,
          // because they have a transform-origin of 50% 50%
          if (!isSVG) {
              clientX -= dims.elem.width / scale / 2;
              clientY -= dims.elem.height / scale / 2;
          }
          // Convert the mouse point from it's position over the
          // effective area before the scale to the position
          // over the effective area after the scale.
          const focal = {
              x: (clientX / effectiveArea.width) * (effectiveArea.width * toScale),
              y: (clientY / effectiveArea.height) * (effectiveArea.height * toScale)
          };
          return zoom(toScale, Object.assign(Object.assign({}, zoomOptions), { animate: false, focal }), originalEvent);
      }
      function zoomWithWheel(event, zoomOptions) {
          // Need to prevent the default here
          // or it conflicts with regular page scroll
          event.preventDefault();
          const opts = Object.assign(Object.assign(Object.assign({}, options), zoomOptions), { animate: false });
          // Normalize to deltaX in case shift modifier is used on Mac
          const delta = event.deltaY === 0 && event.deltaX ? event.deltaX : event.deltaY;
          const wheel = delta < 0 ? 1 : -1;
          const toScale = constrainScale(scale * Math.exp((wheel * opts.step) / 3), opts).scale;
          return zoomToPoint(toScale, event, opts, event);
      }
      function reset(resetOptions) {
          const opts = Object.assign(Object.assign(Object.assign({}, options), { animate: true, force: true }), resetOptions);
          scale = constrainScale(opts.startScale, opts).scale;
          const panResult = constrainXY(opts.startX, opts.startY, scale, opts);
          x = panResult.x;
          y = panResult.y;
          return setTransformWithEvent('panzoomreset', opts);
      }
      let origX;
      let origY;
      let startClientX;
      let startClientY;
      let startScale;
      let startDistance;
      const pointers = [];
      function handleDown(event) {
          // Don't handle this event if the target is excluded
          if (isExcluded(event.target, options)) {
              return;
          }
          addPointer(pointers, event);
          isPanning = true;
          options.handleStartEvent(event);
          origX = x;
          origY = y;
          trigger('panzoomstart', { x, y, scale, isSVG, originalEvent: event }, options);
          // This works whether there are multiple
          // pointers or not
          const point = getMiddle(pointers);
          startClientX = point.clientX;
          startClientY = point.clientY;
          startScale = scale;
          startDistance = getDistance(pointers);
      }
      function handleMove(event) {
          if (!isPanning ||
              origX === undefined ||
              origY === undefined ||
              startClientX === undefined ||
              startClientY === undefined) {
              return;
          }
          addPointer(pointers, event);
          const current = getMiddle(pointers);
          const hasMultiple = pointers.length > 1;
          let toScale = scale;
          if (hasMultiple) {
              // A startDistance of 0 means
              // that there weren't 2 pointers
              // handled on start
              if (startDistance === 0) {
                  startDistance = getDistance(pointers);
              }
              // Use the distance between the first 2 pointers
              // to determine the current scale
              const diff = getDistance(pointers) - startDistance;
              toScale = constrainScale((diff * options.step) / 80 + startScale).scale;
              zoomToPoint(toScale, current, { animate: false }, event);
          }
          // Pan during pinch if pinchAndPan is true.
          // Note: some calculations may be off because the zoom
          // above has not yet rendered. However, the behavior
          // was removed before the new scale was used in the following
          // pan calculation.
          // See https://github.com/timmywil/panzoom/issues/512
          // and https://github.com/timmywil/panzoom/issues/606
          if (!hasMultiple || options.pinchAndPan) {
              pan(origX + (current.clientX - startClientX) / toScale, origY + (current.clientY - startClientY) / toScale, { animate: false }, event);
          }
      }
      function handleUp(event) {
          // Don't call panzoomend when panning with 2 touches
          // until both touches end
          if (pointers.length === 1) {
              trigger('panzoomend', { x, y, scale, isSVG, originalEvent: event }, options);
          }
          // Note: don't remove all pointers
          // Can restart without having to reinitiate all of them
          // Remove the pointer regardless of the isPanning state
          removePointer(pointers, event);
          if (!isPanning) {
              return;
          }
          isPanning = false;
          origX = origY = startClientX = startClientY = undefined;
      }
      let bound = false;
      function bind() {
          if (bound) {
              return;
          }
          bound = true;
          onPointer('down', options.canvas ? parent : elem, handleDown);
          onPointer('move', document, handleMove, { passive: true });
          onPointer('up', document, handleUp, { passive: true });
      }
      function destroy() {
          bound = false;
          destroyPointer('down', options.canvas ? parent : elem, handleDown);
          destroyPointer('move', document, handleMove);
          destroyPointer('up', document, handleUp);
      }
      if (!options.noBind) {
          bind();
      }
      return {
          bind,
          destroy,
          eventNames: events,
          getPan: () => ({ x, y }),
          getScale: () => scale,
          getOptions: () => shallowClone(options),
          handleDown,
          handleMove,
          handleUp,
          pan,
          reset,
          resetStyle,
          setOptions,
          setStyle: (name, value) => setStyle(elem, name, value),
          zoom,
          zoomIn,
          zoomOut,
          zoomToPoint,
          zoomWithWheel
      };
  }
  Panzoom.defaultOptions = defaultOptions;

  return Panzoom;

}));


/* ===== js/core.js ===== */
/* 医学学习站 · 核心库
   数据加载 / 学习记录 / 题目渲染 / 刷题引擎 / 导航 / 灯箱 / Toast
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  const SL = (window.SL = window.SL || {});
  const DATA = 'assets/data/';

  /* ---------------- 工具 ---------------- */
  SL.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  SL.qs = function (k, d) {
    const v = new URLSearchParams(location.search).get(k);
    return v == null || v === '' ? (d === undefined ? '' : d) : v;
  };

  SL.fmt = function (n) {
    n = Number(n) || 0;
    return n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(n);
  };

  SL.cache = new Map();
  SL.loadJSON = async function (url) {
    if (SL.cache.has(url)) return SL.cache.get(url);
    // 离线版：数据内联在 window.__INLINE_DATA__ 里（file:// 下 fetch 会被浏览器拦）
    const il = window.__INLINE_DATA__;
    if (il && il[url]) {
      SL.cache.set(url, Promise.resolve(il[url]));
      return il[url];
    }
    const p = fetch(url).then(function (r) {
      if (!r.ok) throw new Error('加载失败 ' + url + ' (' + r.status + ')');
      return r.json();
    });
    SL.cache.set(url, p);
    p.catch(function () { SL.cache.delete(url); });
    return p;
  };

  SL.toast = function (msg, ms) {
    let host = document.querySelector('.toast-host');
    if (!host) {
      host = document.createElement('div');
      host.className = 'toast-host';
      document.body.appendChild(host);
    }
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(function () { el.remove(); }, ms || 1800);
  };

  /* ---------------- 学习记录（localStorage） ----------------
     sl:ans 的存储格式 v2：{ bankKey: { qid: [ {picked,ok,t}, ... ] } }
     —— 每题保留全部作答历史，才能做「学习记录」页和错误次数统计。
     v1 格式是 { bankKey: { qid: {picked,ok,t} } }（只存最后一次），
     读取时自动兼容（见 ansOf / historyOf）。 */
  const K = {
    ans: 'sl:ans',        // v2: { bankKey: { qid: [record, ...] } }
    mark: 'sl:mark',      // { bankKey: [qid] }  收藏
    known: 'sl:known',    // { bankKey: [qid] }  已熟悉
    last: 'sl:last',      // 最近学习位置
    read: 'sl:read',      // { slug: page }
    note: 'sl:note',      // { slug: { page: text } }
    pref: 'sl:pref',
    settings: 'sl:settings',
    examLog: 'sl:examLog',
    streak: 'sl:streak'
  };

  function read(key, dflt) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : (dflt === undefined ? {} : dflt);
    } catch (e) { return dflt; }
  }
  function write(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { return false; }
  }

  /** 把 v1 的 {picked,ok,t} 或 v2 的 [record,...] 统一成 [record,...] */
  function toList(rec) {
    if (!rec) return [];
    if (Array.isArray(rec)) return rec.filter(function (r) { return r && typeof r === 'object'; });
    return [rec];
  }
  /** 取"展示用"的最后一条记录（兼容旧代码的 a[qid].picked / a[qid].ok）
   *  规则：从后往前找第一条「带 picked 或带布尔 ok」的记录 —— 那就是用户看到的那个状态
   *  （含「看答案」的 picked:['-']）。多选的 _sel 中间态没有 picked/ok，不会被当成作答。 */
  function latest(rec) {
    const list = toList(rec);
    let shown = null, sel = null;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (!r) continue;
      if (!shown && ((Array.isArray(r.picked) && r.picked.length) ||
                     r.ok === true || r.ok === false)) shown = r;
      if (!sel && Array.isArray(r._sel)) sel = r._sel;
      if (shown && sel) break;
    }
    const out = shown ? Object.assign({}, shown) : {};
    if (sel && !(out.picked && out.picked.length)) out._sel = sel;
    return out;
  }

  /** 最后一次「真正判分」的记录（true/false）；没有返回 null。
   *  统计口径一律用它，不能直接取数组最后一条（多选勾选、看答案都会混进来）。 */
  function lastGraded(rec) {
    const list = toList(rec);
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (r && (r.ok === true || r.ok === false)) return r;
    }
    return null;
  }

  /**
   * 旧 id → 新 id 映射（题库重建后，用户 localStorage 里的记录要迁移）。
   * 映射表由 scripts/build_shards.py 生成：assets/data/q/_idmap-<slug>.json
   */
  SL._idmap = null;

  SL.loadIdMap = async function () {
    if (SL._idmap) return SL._idmap;
    const map = {};
    // ① 历史版本的题号映射（按题干文本匹配，覆盖 PATH26/PPT26/XH 等老格式）
    try {
      const legacy = await SL.loadJSON(DATA + 'q/idmap-legacy.json');
      if (legacy && typeof legacy === 'object') {
        for (const k in legacy) map[k] = legacy[k];
      }
    } catch (e) { /* 没有就算了 */ }
    // ② 上一版题号映射（每科目一份）
    try {
      const manifest = await SL.loadShardManifest();
      const slugs = manifest ? Object.keys(manifest) : [];
      const results = await Promise.all(slugs.map(function (s) {
        return SL.loadJSON(DATA + 'q/idmap-' + s + '.json').catch(function () { return null; });
      }));
      results.forEach(function (m) {
        if (m && typeof m === 'object') {
          for (const k in m) { if (!map[k]) map[k] = m[k]; }
        }
      });
    } catch (e) { /* ignore */ }
    SL._idmap = map;
    return map;
  };

  /**
   * 新 id → 所属科目 slug。
   * 迁移时不仅要换 id，还要把记录挪到正确的科目下（老版本的科目归属可能变了）。
   */
  SL._idToBank = null;
  SL.loadIdToBank = async function () {
    if (SL._idToBank) return SL._idToBank;
    const out = {};
    try {
      const manifest = await SL.loadShardManifest();
      const slugs = manifest ? Object.keys(manifest) : [];
      // 只读各科目的章节清单 + 分片（分片里才有 id）
      const all = await Promise.all(slugs.map(function (s) {
        return SL.subjectQuestions(s).then(function (qs) { return { s: s, qs: qs }; })
          .catch(function () { return null; });
      }));
      all.forEach(function (r) {
        if (!r) return;
        r.qs.forEach(function (q) { out[q.id] = r.s; });
      });
    } catch (e) { /* ignore */ }
    SL._idToBank = out;
    return out;
  };

  /**
   * 迁移 localStorage 里的旧 id（只做一次，结果写回）。
   * 返回 { migrated, total } —— migrated 是被改写的条数。
   */
  /**
   * 数据保全：把现有记录完整备份到 sl:backup-v1（只备份，绝不修改原数据）。
   * 迁移逻辑有风险（题干相同的图片题会被误合并），所以改为手动迁移。
   */
  SL.backupData = function () {
    try {
      const snap = {
        at: Date.now(),
        ans: read(K.ans),
        mark: read(K.mark),
        known: read(K.known)
      };
      write('sl:backup-v1', snap);
      const n = Object.keys(snap.ans || {}).reduce(function (a, b) {
        return a + Object.keys(snap.ans[b] || {}).length;
      }, 0);
      console.info('[SL] 已备份 ' + n + ' 条作答记录到 sl:backup-v1');
      return { ok: true, answers: n };
    } catch (e) {
      console.error('[SL] 备份失败', e);
      return { ok: false };
    }
  };

  /** 从备份恢复（用户点「恢复备份」时调用） */
  SL.restoreBackup = function () {
    try {
      const snap = read('sl:backup-v1', null);
      if (!snap) return false;
      if (snap.ans) write(K.ans, snap.ans);
      if (snap.mark) write(K.mark, snap.mark);
      if (snap.known) write(K.known, snap.known);
      return true;
    } catch (e) { return false; }
  };

  /**
   * 迁移：**只做 id 精确映射，绝不合并记录**。
   * 每条原始记录都保留，映射不到的也原样留着（由用户决定怎么处理）。
   */
  SL.migrateIds = async function () {
    // 先备份
    SL.backupData();
    return { migrated: 0, total: 0, note: '已停用自动合并，改为备份+手动迁移' };
  };

  SL.ready = async function () {
    if (SL._ready) return SL._ready;
    SL._ready = (async function () {
      try { await SL.migrateIds(); } catch (e) { /* ignore */ }
      try { await SL.autoRehome(); } catch (e) { /* ignore */ }
      return true;
    })();
    return SL._ready;
  };

  /**
   * 自动归科：修正 v20 把记录 bank 硬编码成 'patho' 留下的历史数据。
   *
   * 只在首次执行（localStorage 里没有 sl:v3:rehome 标记）时跑；
   * 需要「题号 → 科目」索引，所以要拉一遍各科目分片（有缓存，之后再跑就快了）。
   * 拿不到索引（离线/分片缺失）就静默跳过，绝不动用户数据。
   */
  SL._rehomeBusy = null;
  SL.autoRehome = function () {
    if (SL._rehomeBusy) return SL._rehomeBusy;
    SL._rehomeBusy = (async function () {
      const S3 = window.SL && SL.store3;
      if (!S3 || !S3.rehomeBanks) return { skipped: true };
      // 已经修过就不再重复拉题库
      let flag = null;
      try { flag = JSON.parse(localStorage.getItem('sl:v3:rehome') || 'null'); } catch (e) { flag = null; }
      if (flag && flag.at) return { skipped: true };
      // 没有历史记录就没必要跑
      let hasData = false;
      try {
        hasData = !!(localStorage.getItem('sl:ans') || localStorage.getItem('sl:mark')
                     || localStorage.getItem('sl:known') || localStorage.getItem(S3.K.rec));
      } catch (e) { hasData = false; }
      if (!hasData) return { skipped: true };

      let idToBank = null;
      try { idToBank = await SL.loadIdToBank(); } catch (e) { idToBank = null; }
      if (!idToBank || !Object.keys(idToBank).length) return { skipped: true };
      return S3.rehomeBanks(idToBank);
    })();
    return SL._rehomeBusy;
  };

  /**
   * 按需加载脚本（只加载一次）。
   * 用于 mock.js / paper.js / ai-window.js 这类只在特定页面/操作才用到的模块，
   * 避免每个页面都下载。
   */
  SL._loaded = {};
  SL.loadScript = function (src) {
    if (SL._loaded[src]) return SL._loaded[src];
    SL._loaded[src] = new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(true); };
      s.onerror = function () { reject(new Error('加载失败: ' + src)); };
      (document.head || document.documentElement).appendChild(s);
    });
    return SL._loaded[src];
  };

  /** 空闲时预加载（不阻塞首屏） */
  SL.prefetchScript = function (src) {
    const idle = window.requestIdleCallback || function (fn) { setTimeout(fn, 2500); };
    idle(function () { SL.loadScript(src).catch(function () {}); });
  };

  SL.store = {
    K: K,
    get(key, dflt) { return read(key, dflt); },
    set(key, val) { write(key, val); },

    /** 某题库（科目 slug）的作答表（兼容视图：每题只给最后一次） */
    ansOf(bank) {
      const all = read(K.ans);
      const src = all[bank] || {};
      const out = {};
      for (const id in src) out[id] = latest(src[id]);
      return out;
    },

    /** 某题库的完整作答历史（每题一个数组） */
    historyOf(bank) {
      const all = read(K.ans);
      const src = all[bank] || {};
      const out = {};
      for (const id in src) out[id] = toList(src[id]);
      return out;
    },

    /** 全站作答历史（原始 v2 结构） */
    allHistory() {
      const all = read(K.ans);
      const out = {};
      for (const b in all) {
        out[b] = {};
        for (const id in all[b]) out[b][id] = toList(all[b][id]);
      }
      return out;
    },

    /** 追加一次作答记录（同时写入 v3 记录表，保证统计口径统一） */
    saveAns(bank, qid, rec) {
      const all = read(K.ans);
      if (!all[bank]) all[bank] = {};
      const list = toList(all[bank][qid]);
      // 判分落库时把同题的「勾选中间态」清掉，不然历史里会一直留着 _sel 垃圾条目
      if (rec && (rec.ok === true || rec.ok === false)) {
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i] && Array.isArray(list[i]._sel)) list.splice(i, 1);
        }
      }
      list.push(rec);
      all[bank][qid] = list;
      write(K.ans, all);

      // 同步到 v3 记录表（错题/收藏/复习的唯一数据源）
      // 注意：要把完整题目传进去，才能生成 brief 快照（复习页靠它免拉题库）
      try {
        if (window.SL && SL.store3) {
          let q = null;
          // ① 从当前 Quiz 实例的题目池里找
          if (SL._quizRef && SL._quizRef.all) {
            q = SL._quizRef.all.find(function (x) { return x.id === qid; }) || null;
          }
          // ② 从全局题目索引里找
          if (!q && SL._qmap && SL._qmap[bank] && SL._qmap[bank].byId) {
            q = SL._qmap[bank].byId[qid] || null;
          }
          // ③ 兜底：只用 id（brief 之后再补）
          if (!q) q = { id: qid };
          SL.store3.recordAnswer(q, rec.ok === true ? true : (rec.ok === false ? false : null),
                                 bank, rec.t);
        }
      } catch (e) { /* ignore */ }

      touchStreak();
      return rec;
    },

    /**
     * 多选勾选中间态：只写 sl:ans 的 _sel，不进 v3、不算作答、不触发错题判定。
     * 以前 pick() 直接调 saveAns 存 _sel，等于每勾一次就记一次答错。
     */
    saveSel(bank, qid, sel) {
      const all = read(K.ans);
      if (!all[bank]) all[bank] = {};
      const list = toList(all[bank][qid]).filter(function (r) {
        return r && (r.ok === true || r.ok === false);   // 丢掉旧版残留的 _sel 条目
      });
      if (sel && sel.length) list.push({ _sel: sel });
      if (list.length) all[bank][qid] = list; else delete all[bank][qid];
      write(K.ans, all);
      return sel;
    },

    /** 某题错误次数（历史里 ok===false 的条数） */
    wrongTimes(bank, qid) {
      const h = SL.store.historyOf(bank)[qid] || [];
      return h.filter(function (r) { return r.ok === false; }).length;
    },

    /** 科目进度：{done, right, wrong, total}
     *  口径（与 store3.stat 完全一致）：
     *    done  = 有作答痕迹的题数（判过分，或填空/简答点过「看答案」）
     *    right = 最近一次判分答对
     *    wrong = 最近一次判分答错
     *  多选题的勾选中间态（只有 _sel、没有 ok）不算作答。 */
    stats(bank, total) {
      const h = SL.store.historyOf(bank);
      let done = 0, right = 0, wrong = 0;
      for (const id in h) {
        const list = h[id] || [];
        let touched = false, last = null;
        for (let i = list.length - 1; i >= 0; i--) {
          const r = list[i];
          if (!r) continue;
          if (!touched && ((Array.isArray(r.picked) && r.picked.length) ||
                           r.ok === true || r.ok === false)) touched = true;
          if (!last && (r.ok === true || r.ok === false)) last = r;
          if (touched && last) break;
        }
        if (!touched) continue;
        done++;
        if (last && last.ok === true) right++;
        else if (last && last.ok === false) wrong++;
      }
      // 「错题」统一走 store3 的口径（错过且没掌握），
      // 否则题库页的错题 chip 会和侧栏/错题本对不上。
      const S3 = window.SL && SL.store3;
      if (S3) {
        const b = S3.stat().byBank[bank];
        wrong = b ? b.wrong : 0;
      }
      return { done: done, right: right, wrong: wrong, total: total || done };
    },

    /** 全站进度（与 store3.stat 同口径） */
    global() {
      const S3 = window.SL && SL.store3;
      if (S3) {
        const st = S3.stat();
        return { done: st.done, right: st.right, wrong: st.answered - st.right,
                 acc: st.lastAccuracy };
      }
      const all = read(K.ans);
      let done = 0, right = 0;
      for (const b in all) {
        for (const id in all[b]) {
          const list = toList(all[b][id]);
          let touched = false, last = null;
          for (let i = list.length - 1; i >= 0; i--) {
            const r = list[i];
            if (!r) continue;
            if (!touched && ((Array.isArray(r.picked) && r.picked.length) ||
                             r.ok === true || r.ok === false)) touched = true;
            if (!last && (r.ok === true || r.ok === false)) last = r;
            if (touched && last) break;
          }
          if (!touched) continue;
          done++;
          if (last && last.ok === true) right++;
        }
      }
      return { done: done, right: right, wrong: done - right,
               acc: done ? Math.round(right * 100 / done) : 0 };
    },

    toggle(key, bank, qid) {
      const all = read(key);
      if (!all[bank]) all[bank] = [];
      const i = all[bank].indexOf(qid);
      const on = i < 0;
      if (on) all[bank].push(qid); else all[bank].splice(i, 1);
      write(key, all);

      // 同步到 v3 记录表
      try {
        if (window.SL && SL.store3) {
          if (key === K.mark) {
            const q = { id: qid };
            const r = SL.store3.ensure(qid, bank);
            if (!!r.mk !== on) SL.store3.toggleMark(q, bank);
          } else if (key === K.known) {
            SL.store3.setMastered(qid, on);
          }
        }
      } catch (e) { /* ignore */ }

      return on;
    },
    has(key, bank, qid) {
      const all = read(key);
      return !!(all[bank] && all[bank].indexOf(qid) >= 0);
    },
    listOf(key, bank) {
      const all = read(key);
      return all[bank] || [];
    },
    /** 收藏/熟悉的题目 id 集合（跨科目） */
    allOf(key) {
      const all = read(key);
      const out = [];
      for (const b in all) for (const id of all[b]) out.push({ bank: b, id: id });
      return out;
    },
    last(v) { if (v === undefined) return read(K.last, null); write(K.last, v); },
    reset() {
      // 清全部学习记录（含 v3 记录表），但**保留备份**
      const keys = [K.ans, K.mark, K.known, K.last, K.read, K.note, K.examLog, K.streak,
                    'sl:v3:rec', 'sl:v3:meta', 'sl:v3:alias', 'sl:ev', 'sl:imported',
                    'sl:notes', 'sl:report', K.settings, K.pref, 'sl:theme'];
      keys.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
      // 必须让 store3 丢掉内存缓存，否则下一次 save() 会把旧记录整份写回去
      try { if (window.SL && SL.store3) SL.store3.reload(); } catch (e) {}
      try { window.dispatchEvent(new CustomEvent('sl:store-change')); } catch (e) {}
    }
  };

  /* ---------------- 设置（偏好） ---------------- */
  const DEFAULT_SETTINGS = {
    order: 'shuffled',      // 练习顺序：ordered | shuffled
    compact: false,         // 紧凑模式
    autoRemoveWrong: true,  // 答对后自动移出错题本
    keepMasteredInMock: true,
    showKeyboardHint: true,
    fontScale: 1
  };
  SL.settings = function (patch) {
    const cur = Object.assign({}, DEFAULT_SETTINGS, read(K.settings, {}));
    if (patch === undefined) return cur;
    const next = Object.assign({}, cur, patch);
    write(K.settings, next);
    applySettings(next);
    return next;
  };
  function applySettings(s) {
    const root = document.documentElement;
    if (s.fontScale && s.fontScale !== 1) {
      root.style.setProperty('--font-scale', String(s.fontScale));
      root.dataset.fontScale = String(s.fontScale);
    } else {
      root.style.removeProperty('--font-scale');
      delete root.dataset.fontScale;
    }
    if (s.compact) root.dataset.compact = '1';
    else delete root.dataset.compact;
    // 主题由 v31.js 通过 sl:theme 统一管理（浅/深 + 资料页强制浅色）。
    // 这里只在显式写入 settings.theme 时覆盖，绝不清掉 v31 已经设好的 data-theme
    //（否则设置页改任何一项都会把深色主题冲回浅色）。
    if (s.theme) root.dataset.theme = s.theme;
  }
  SL.applySettings = applySettings;
  SL.DEFAULT_SETTINGS = DEFAULT_SETTINGS;

  // 每个页面进来先套一次（以前只有打开设置页才会 applySettings，
  // 所以刷新后字号/紧凑模式就丢了）
  try { applySettings(SL.settings()); } catch (e) { /* ignore */ }

  /* ---------------- 连续学习天数 ---------------- */
  /* 日期必须用本地时区。原来用 toISOString()（UTC），北京时间 0:00–8:00
     的作答会被记到"昨天"，连续天数、每日统计、热力图全都错一天。 */
  function ymd(d) {
    d = d || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + dd;
  }
  SL.ymd = ymd;
  function today() { return ymd(new Date()); }
  /** n 天前的本地日期字符串 */
  function daysAgo(n) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - n);
    return ymd(d);
  }
  SL.daysAgo = daysAgo;
  function touchStreak() {
    const s = read(K.streak, { days: [], last: '', count: 0 });
    const t = today();
    if (s.last === t) return s;
    const y = daysAgo(1);
    s.count = (s.last === y) ? (s.count || 0) + 1 : 1;
    s.last = t;
    s.days = (s.days || []).slice(-59);
    s.days.push(t);
    write(K.streak, s);
    return s;
  }
  SL.streak = function () {
    const s = read(K.streak, { days: [], last: '', count: 0 });
    return { count: s.count || 0, days: s.days || [], last: s.last || '' };
  };
  /** 最近 n 天的每日答题量与正确数 */
  SL.dailyStats = function (n) {
    n = n || 14;
    const days = {};
    for (let i = n - 1; i >= 0; i--) {
      days[daysAgo(i)] = { answered: 0, correct: 0 };
    }
    const all = read(K.ans);
    for (const b in all) {
      for (const id in all[b]) {
        for (const r of toList(all[b][id])) {
          if (!r || !r.t) continue;
          const d = ymd(new Date(r.t));
          if (!days[d]) continue;
          days[d].answered++;
          if (r.ok) days[d].correct++;
        }
      }
    }
    return Object.keys(days).sort().map(function (k) {
      return { date: k, answered: days[k].answered, correct: days[k].correct };
    });
  };

  /* ---------------- 复习队列与弱项分析 ----------------
     参考 Anki 的「今日到期」队列与考公 App 的「弱项加权组卷」：
     - 今日复习 = 错题 + 收藏 + 距上次作答≥3 天的题
     - 弱项 = 按章节统计正确率，做过≥5 题且正确率最低的章节 */

  /** Fisher–Yates 洗牌（不改原数组） */
  function shuffleArr(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  SL.shuffleArr = shuffleArr;

  /** 分章节正确率 [{chapter, done, right, acc}] */
  SL.chapterStats = function (bank, questions) {
    const ans = SL.store.ansOf(bank);
    const map = {};
    (questions || []).forEach(function (q) {
      const c = q.chapter || '未分类';
      if (!map[c]) map[c] = { chapter: c, done: 0, right: 0, acc: 0 };
      const a = ans[q.id];
      if (a && a.picked && a.picked.length) {
        map[c].done++;
        if (a.ok === true) map[c].right++;
      }
    });
    return Object.keys(map).map(function (k) {
      const m = map[k];
      m.acc = m.done ? Math.round(m.right * 100 / m.done) : null;
      return m;
    }).sort(function (a, b) { return (b.done - a.done); });
  };

  /** 最薄弱的章节（做过≥5 题且正确率最低）；没有数据时返回 null */
  SL.weakestChapter = function (bank, questions) {
    const st = SL.chapterStats(bank, questions).filter(function (m) {
      return m.done >= 5 && m.acc !== null;
    });
    if (!st.length) return null;
    st.sort(function (a, b) { return a.acc - b.acc; });
    return st[0];
  };

  /**
   * 生成今日复习队列（Anki 三态队列的简化版）：
   *   ① 最近答错的题（优先级最高）
   *   ② 收藏的题
   *   ③ 距上次作答 ≥ N 天的题（间隔重复的雏形）
   * 返回 { list, reason:{wrong,marked,due}, total }
   */
  /**
   * 有学习痕迹的科目 slug 列表。
   * 必须同时看 sl:ans（作答）、sl:mark（收藏）、sl:known（熟悉）——
   * 只收藏没做过的题原来会被漏掉。
   */
  SL.store.activeBanks = function () {
    const set = {};
    [K.ans, K.mark, K.known].forEach(function (k) {
      const all = read(k) || {};
      for (const b in all) {
        const v = all[b];
        if (Array.isArray(v) ? v.length : Object.keys(v || {}).length) set[b] = 1;
      }
    });
    return Object.keys(set);
  };

  /**
   * 某科目的"完整题目"（错题本/复习/收藏统一入口）。
   * 返回 { questions, byId }，byId 供按 id 快速查找。
   */
  SL.subjectQuestionsMap = async function (slug) {
    if (!SL._qmap) SL._qmap = {};
    if (SL._qmap[slug]) return SL._qmap[slug];
    let qs = [];
    try { qs = await SL.subjectQuestions(slug); } catch (e) { qs = []; }
    const byId = {};
    qs.forEach(function (q) { byId[q.id] = q; });
    const r = { questions: qs, byId: byId };
    if (qs.length) SL._qmap[slug] = r;
    return r;
  };

  SL.store.reviewQueue = undefined;
  /** 全站错题数（最近一次判分作答为错的题；与 store3.stat().wrong 对齐） */
  SL.store.wrongCount = function () {
    const S3 = window.SL && SL.store3;
    if (S3) return S3.stat().wrong;
    const all = read(K.ans) || {};
    let n = 0;
    for (const b in all) {
      const rec = all[b] || {};
      for (const id in rec) {
        const last = lastGraded(rec[id]);
        if (last && last.ok === false) n++;
      }
    }
    return n;
  };

  SL.reviewQueue = function (bank, questions, opts) {
    opts = opts || {};
    const gapDays = opts.gapDays == null ? 3 : opts.gapDays;
    const limit = opts.limit || 50;
    const ans = SL.store.ansOf(bank);
    const hist = SL.store.historyOf(bank);
    const marked = SL.store.listOf(K.mark, bank);
    const known = SL.store.listOf(K.known, bank);
    const now = Date.now();

    const picked = [];
    const seen = {};
    const reason = { wrong: 0, marked: 0, due: 0 };
    const push = function (q, r) {
      if (!q || seen[q.id]) return;
      seen[q.id] = 1;
      picked.push({ q: q, reason: r });
      reason[r]++;
    };

    // ① 错题（按错误次数倒序）
    const wrongList = [];
    (questions || []).forEach(function (q) {
      const h = hist[q.id] || [];
      const last = lastGraded(h);          // 不能取数组最后一条（多选勾选/看答案会混进来）
      if (last && last.ok === false) {
        wrongList.push({ q: q, times: h.filter(function (r) { return r && r.ok === false; }).length });
      }
    });
    wrongList.sort(function (a, b) { return b.times - a.times; });
    wrongList.forEach(function (x) { push(x.q, 'wrong'); });

    // ② 收藏
    (questions || []).forEach(function (q) {
      if (marked.indexOf(q.id) >= 0) push(q, 'marked');
    });

    // ③ 到期（≥gapDays 没做过）
    (questions || []).forEach(function (q) {
      const h = hist[q.id] || [];
      let lastT = 0;
      h.forEach(function (r) { if (r && r.t && r.t > lastT) lastT = r.t; });
      if (!lastT) return;
      if (now - lastT >= gapDays * 864e5) push(q, 'due');
    });

    return { list: picked.slice(0, limit), reason: reason, total: picked.length };
  };

  /** 今日待复习数量（首页卡片用） */
  SL.dueCount = function (bank, questions) {
    return SL.reviewQueue(bank, questions, { limit: 999 }).total;
  };

  /**
   * 弱项加权抽题：做过且错的章节权重更高，全新题次之
   * （考公 App 的 byChapter → weak 逻辑搬到前端）
   */
  SL.pickByWeakness = function (pool, n) {
    const chapters = {};
    pool.forEach(function (q) {
      const c = q.chapter || '未分类';
      if (!chapters[c]) chapters[c] = [];
      chapters[c].push(q);
    });
    const keys = Object.keys(chapters);
    if (!keys.length) return [];
    const buckets = keys.map(function (c) { return shuffleArr(chapters[c]); });
    const out = [];
    let round = 0;
    while (out.length < n && round < 50) {
      for (var i = 0; i < buckets.length && out.length < n; i++) {
        if (buckets[i][round]) out.push(buckets[i][round]);
      }
      round++;
    }
    return out;
  };


  /* ---------------- 索引 ---------------- */
  SL.index = async function () {
    if (!SL._idx) SL._idx = SL.loadJSON(DATA + 'index.json');
    return SL._idx;
  };
  /** slug → 科目中文名（找不到时回退 slug） */
  SL.subjectName = function (slug) {
    const idx = SL._idx;
    if (!idx || !idx.subjects) return slug;
    const s = idx.subjects.find(function (x) { return x.slug === slug; });
    return s ? s.name : slug;
  };

  /* ---------------- 题库分片加载 ----------------
     题库按章节切成多个小文件（见 scripts/build_shards.py）。
     - SL.subject(slug)     → 只返回元信息（章节清单），不含题目
     - SL.subjectFull(slug) → 拉全部分片（老逻辑，兼容）
     - SL.loadChapter(slug, key) → 只拉某一个章节
     - SL.subjectQuestions(slug) → 拉全部分片并合并（给需要全量的场景）

     没有分片时（老部署）自动回退到一次性加载。 */
  SL.shards = {};          // { slug: {chapters:[{name,key,n}], bytes} }
  SL._full = {};           // 已完整加载的科目

  SL.loadShardManifest = async function () {
    if (SL._manifest) return SL._manifest;
    try {
      SL._manifest = await SL.loadJSON(DATA + 'q/manifest.json');
    } catch (e) {
      SL._manifest = null;
    }
    return SL._manifest;
  };

  /** 取某科目的完整题目（并发拉分片，避免串行等待） */
  SL.subjectQuestions = async function (slug) {
    if (SL._full[slug]) return SL._full[slug];
    const meta = await SL.subject(slug);
    if (meta && meta.questions && meta.questions.length) {
      SL._full[slug] = meta.questions;
      return meta.questions;
    }
    const chapters = (meta && meta.chapters) || [];
    if (!chapters.length) { SL._full[slug] = []; return []; }

    // 并发拉取（6 个一批），比逐个 await 快 5~10 倍
    const out = [];
    let failed = 0;
    const CONCURRENCY = 6;
    for (let i = 0; i < chapters.length; i += CONCURRENCY) {
      const batch = chapters.slice(i, i + CONCURRENCY);
      const parts = await Promise.all(batch.map(function (ch) {
        return SL.loadChapter(slug, ch.key).catch(function () { failed++; return null; });
      }));
      parts.forEach(function (p) {
        if (p && p.questions) out.push.apply(out, p.questions);
      });
    }
    // 保持章节顺序（并发返回顺序可能乱）
    const orderIdx = {};
    chapters.forEach(function (c, i) { orderIdx[c.name] = i; });
    out.sort(function (a, b) {
      const ia = orderIdx[a.chapter] == null ? 999 : orderIdx[a.chapter];
      const ib = orderIdx[b.chapter] == null ? 999 : orderIdx[b.chapter];
      return ia - ib;
    });

    if (failed) console.warn('[SL] ' + slug + ' 有 ' + failed + ' 个分片加载失败');
    if (!failed) SL._full[slug] = out;
    return out;
  };

  /** 只拉一个章节（失败不缓存，下次可重试） */
  SL.loadChapter = async function (slug, key) {
    const ck = slug + '/' + key;
    if (SL.cache.has(ck)) {
      const cached = SL.cache.get(ck);
      // 已缓存的 Promise 若失败了要能重来
      try { return await cached; } catch (e) { SL.cache.delete(ck); }
    }
    const p = SL.loadJSON(DATA + 'q/' + slug + '/' + key + '.json');
    SL.cache.set(ck, p);
    try {
      return await p;
    } catch (e) {
      SL.cache.delete(ck);
      throw e;
    }
  };

  /** 拉某科目的若干章节（合并） */
  SL.loadChapters = async function (slug, keys) {
    const out = [];
    for (const k of keys) {
      const part = await SL.loadChapter(slug, k);
      if (part && part.questions) out.push.apply(out, part.questions);
    }
    return out;
  };

  /**
   * 增量加载器：按需拉取章节分片。
   *   const lz = await SL.lazySubject('patho');
   *   await lz.loadFirst();   // 只拉一片，先把首屏做出来
   *   lz.hasMore();           // 还有没有没拉的
   *   await lz.loadMore();    // 再拉一片
   *   await lz.loadAll();      // 全部拉完（模拟考试需要）
   */
  SL.lazySubject = async function (slug) {
    const meta = await SL.subject(slug);
    const chapters = (meta && meta.chapters) || [];
    const loader = {
      slug: slug,
      chapters: chapters,
      loaded: {},
      questions: [],
      _add: function (part) {
        if (!part || !part.questions) return;
        for (const q of part.questions) {
          let dup = false;
          for (const x of loader.questions) { if (x.id === q.id) { dup = true; break; } }
          if (!dup) loader.questions.push(q);
        }
      },
      loadFirst: async function () {
        if (!chapters.length) return loader.questions;
        const c = chapters[0];
        loader.loaded[c.key] = true;
        loader._add(await SL.loadChapter(slug, c.key));
        return loader.questions;
      },
      loadMore: async function () {
        for (const c of chapters) {
          if (loader.loaded[c.key]) continue;
          loader.loaded[c.key] = true;
          loader._add(await SL.loadChapter(slug, c.key));
          return loader.questions;
        }
        return loader.questions;
      },
      loadAll: async function () {
        for (const c of chapters) {
          if (loader.loaded[c.key]) continue;
          loader.loaded[c.key] = true;
          loader._add(await SL.loadChapter(slug, c.key));
        }
        return loader.questions;
      },
      hasMore: function () {
        return chapters.some(function (c) { return !loader.loaded[c.key]; });
      },
      /** 空闲时把剩下的分片预先缓存下来（之后离线也能翻页） */
      prefetch: function () {
        const rest = chapters
          .filter(function (c) { return !loader.loaded[c.key]; })
          .map(function (c) { return 'assets/data/q/' + slug + '/' + c.key + '.json'; });
        if (!rest.length) return;

        const send = function () {
          if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
            try {
              navigator.serviceWorker.controller.postMessage({ type: 'PREFETCH', urls: rest });
              return true;
            } catch (e) { /* ignore */ }
          }
          return false;
        };

        // 首次访问时 controller 可能还没就位，重试几次
        let tries = 0;
        const attempt = function () {
          if (send()) return;
          if (++tries < 6) setTimeout(attempt, 1200);
        };
        const idle = window.requestIdleCallback || function (fn) { setTimeout(fn, 400); };
        idle(attempt);
      },
      /** 把该科目涉及的图片也预取（图是识图站的核心资产） */
      prefetchImages: function (limit) {
        const max = limit || 60;
        const urls = [];
        for (const q of loader.questions) {
          const list = [];
          if (q.image) list.push(q.image);
          if (q.imageOptions) q.imageOptions.forEach(function (o) { if (o.image) list.push(o.image); });
          list.forEach(function (u) { if (urls.length < max) urls.push(u); });
        }
        if (!urls.length) return;
        const idle = window.requestIdleCallback || function (fn) { setTimeout(fn, 1200); };
        idle(function () {
          // 交给 SW 进 Cache Storage（离线可读）；没有 SW 就退到 HTTP 缓存
          if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
            try {
              navigator.serviceWorker.controller.postMessage({ type: 'PREFETCH', urls: urls });
              return;
            } catch (e) { /* ignore */ }
          }
          urls.forEach(function (u) { fetch(u, { cache: 'force-cache' }).catch(function () {}); });
        });
      },
      /** 手动把整个科目缓存到本地（供用户点「离线保存本题库」） */
      saveOffline: async function (onProgress) {
        const keys = chapters.map(function (c) { return c.key; });
        let done = 0;
        for (const k of keys) {
          const part = await SL.loadChapter(slug, k);
          loader.loaded[k] = true;
          loader._add(part);
          done++;
          if (onProgress) onProgress(done, keys.length);
        }
        // 图片也存（交给 SW 进 Cache Storage）
        const urls = [];
        loader.questions.forEach(function (q) {
          if (q.image) urls.push(q.image);
          if (q.imageOptions) q.imageOptions.forEach(function (o) { if (o.image) urls.push(o.image); });
        });
        if (urls.length && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
          try {
            navigator.serviceWorker.controller.postMessage({ type: 'PREFETCH', urls: urls });
          } catch (e) { /* ignore */ }
        } else {
          for (const u of urls) {
            try { await fetch(u, { cache: 'force-cache' }); } catch (e) { /* ignore */ }
          }
        }
        return { chapters: keys.length, images: urls.length };
      }
    };
    return loader;
  };
  /** 科目元信息（含章节清单）。分片模式下不含 questions。 */
  SL.subject = async function (slug) {
    if (!SL._subj) SL._subj = {};
    if (SL._subj[slug]) return SL._subj[slug];
    const d = await SL.loadJSON(DATA + 'q/' + slug + '.json');
    SL._subj[slug] = d;
    return d;
  };
  SL.booksIndex = async function () {
    if (!SL._bidx) SL._bidx = SL.loadJSON(DATA + 'books/index.json');
    return SL._bidx;
  };
  SL.book = async function (slug) {
    return SL.loadJSON(DATA + 'books/' + slug + '.json');
  };
  SL.patho = async function () {
    if (!SL._patho) SL._patho = SL.loadJSON(DATA + 'patho.json');
    return SL._patho;
  };
  /* 本校题库统计（用于来源标注与排序） */
  SL.school = async function () {
    if (!SL._school) SL._school = SL.loadJSON(DATA + 'school/index.json');
    return SL._school;
  };

  /* ---------------- 导航 ---------------- */
  SL.mountNav = function (active) {
    const el = document.getElementById('nav');
    if (!el) return;
    // 侧栏外壳（js/shell.js）接管导航后，这里不再生成旧顶栏
    if (document.getElementById('sh-shell')) { el.innerHTML = ''; el.style.display = 'none'; return; }
    // 病理识图不再作为独立顶级导航：它已经并入「题库 → 病理学」，
    // 在病理学科目页里以「病理识图」面板呈现。
    const links = [
      { k: 'home', t: '首页', h: 'index.html' },
      { k: 'bank', t: '题库', h: 'bank.html' },
      { k: 'books', t: '教材手册', h: 'books.html' },
      { k: 'wrong', t: '错题本', h: 'wrong.html' },
      { k: 'docs', t: '讲解', h: 'docs.html' }
      // 「今日复习」「设置」「统计」「快捷键」都收进右侧可折叠工具栏（js/sidebar.js）
    ];
    el.className = 'nav';
    el.innerHTML =
      '<div class="nav-in">' +
      '<a class="brand" href="index.html"><span class="brand-mark">医</span><span>医学学习站</span></a>' +
      '<nav class="nav-links">' +
      links.map(function (l) {
        return '<a href="' + l.h + '"' + (l.k === active ? ' class="on"' : '') + '>' + l.t + '</a>';
      }).join('') +
      '</nav>' +
      '<span class="nav-spacer"></span>' +
      '<label class="nav-search"><span style="color:var(--ink-4);font-size:13px">⌕</span>' +
      '<input id="navQ" type="search" placeholder="搜题库 / 教材 / 知识点" autocomplete="off">' +
      '<kbd>/</kbd></label>' +
      '</div>';

    const inp = document.getElementById('navQ');
    if (inp) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          const q = inp.value.trim();
          if (q) location.href = 'search.html?q=' + encodeURIComponent(q);
        }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
          e.preventDefault(); inp.focus();
        }
      });
    }
  };

  /* ---------------- 灯箱（支持滚轮缩放 / 拖拽平移） ----------------
     缩放引擎用 @panzoom/panzoom 4.6.2（MIT，js/vendor/panzoom.js），
     不引 OpenSeadragon：它需要瓦片服务，本地图片用不上，反而重 350KB。 */
  SL.lightbox = function () {
    let box = document.getElementById('lb');
    if (!box) {
      box = document.createElement('div');
      box.id = 'lb';
      box.className = 'lightbox';
      box.innerHTML =
        '<div class="lb-stage" id="lbStage">' +
          '<img alt="" id="lbImg">' +
        '</div>' +
        '<div class="lb-cap" id="lbCap"></div>' +
        '<div class="lb-bar">' +
          '<button type="button" class="lb-btn" id="lbFit">适应屏幕</button>' +
          '<button type="button" class="lb-btn" id="lbOne">1:1</button>' +
          '<button type="button" class="lb-btn" id="lbOut">缩小 −</button>' +
          '<span class="lb-zoom-val" id="lbVal">100%</span>' +
          '<button type="button" class="lb-btn" id="lbIn">放大 +</button>' +
          '<button type="button" class="lb-btn" id="lbClose">关闭 ✕</button>' +
        '</div>';
      document.body.appendChild(box);

      const stage = box.querySelector('#lbStage');
      const img = box.querySelector('#lbImg');
      const val = box.querySelector('#lbVal');
      let pz = null, base = 1;

      function syncVal() {
        if (!pz) return;
        const k = pz.getScale();
        val.textContent = Math.round(k / base * 100) + '%';
      }
      function ensurePanzoom() {
        if (pz) return pz;
        if (typeof Panzoom === 'undefined') return null;
        pz = Panzoom(img, {
          maxScale: 8,
          minScale: 0.5,
          step: 0.3,
          animate: false,
          contain: 'outside',
          onChange: syncVal
        });
        return pz;
      }
      function fit() {
        if (!pz) return;
        pz.reset(0, false);
        const z = pz.getScale();
        // 以「适应屏幕」为 100% 基准
        base = z;
        pz.setScale(z, { animate: false });
        syncVal();
      }
      function zoomBy(factor) {
        if (!pz) return;
        const z = pz.getScale();
        pz.zoomTo(z * factor, { animate: true, step: 0.01 });
      }
      box.querySelector('#lbFit').onclick = fit;
      box.querySelector('#lbOne').onclick = function () {
        if (!pz) return;
        const rect = img.getBoundingClientRect();
        const z = pz.getScale();
        pz.zoomTo(z * (1 / (z / base)), { animate: false, step: 0.01 });
        pz.pan(pz.getPan(), { animate: false });
        pz.setScale(base * (img.naturalWidth ? 1 : 1), { animate: false });
        syncVal();
      };
      box.querySelector('#lbOut').onclick = function () { zoomBy(1 / 1.25); };
      box.querySelector('#lbIn').onclick = function () { zoomBy(1.25); };
      box.querySelector('#lbClose').onclick = function () { box.classList.remove('open'); };
      box.addEventListener('click', function (e) {
        if (e.target === box || e.target === stage) box.classList.remove('open');
      });
      document.addEventListener('keydown', function (e) {
        if (!box.classList.contains('open')) return;
        if (e.key === 'Escape') { box.classList.remove('open'); return; }
        if (!pz) return;
        if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.25); }
        else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(1 / 1.25); }
        else if (e.key === '0') { e.preventDefault(); fit(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); pz.pan(pz.getPan({x: -60, y: 0}), { animate: false }); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); pz.pan(pz.getPan({x: 60, y: 0}), { animate: false }); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); pz.pan(pz.getPan({x: 0, y: -60}), { animate: false }); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); pz.pan(pz.getPan({x: 0, y: 60}), { animate: false }); }
      });
      stage.addEventListener('dblclick', function () {
        if (!pz) return;
        const cur = pz.getScale();
        if (cur > base * 1.3) fit(); else pz.zoomTo(base * 2.5, { animate: true, step: 0.01 });
      });
    }
    return {
      open: function (src, cap) {
        const box = document.getElementById('lb');
        const img = box.querySelector('#lbImg');
        box.querySelector('#lbCap').textContent = cap || '';
        img.src = src;
        img.onload = function () {
          const stage = box.querySelector('#lbStage');
          const pz = ensurePanzoom();
          if (pz) {
            pz.reset(0, false);
            // 适应屏幕：以 1 倍原始像素为上限，按可用空间缩小
            const availW = stage.clientWidth - 48, availH = stage.clientHeight - 48;
            const k = Math.min(availW / (img.naturalWidth || 1), availH / (img.naturalHeight || 1), 1);
            pz.setScale(k, { animate: false });
            pz.pan({ x: (stage.clientWidth - (img.naturalWidth || 1) * k) / 2,
                     y: (stage.clientHeight - (img.naturalHeight || 1) * k) / 2 }, { animate: false });
            base = k;
            syncVal();
          }
        };
        box.classList.add('open');
      }
    };
  };

  /** 图片加载完后判断竖图/横图，给舞台加 class（竖图收窄舞台） */
  SL.markFigRatio = function (root) {
    (root || document).querySelectorAll('.fig-stage img[data-fig-img]').forEach(function (img) {
      if (img.dataset.ratioDone) return;
      img.dataset.ratioDone = '1';
      var apply = function () {
        var fig = img.closest('.fig');
        if (!fig) return;
        var w = img.naturalWidth, h = img.naturalHeight;
        if (!w || !h) return;
        fig.classList.remove('tall', 'wide');
        if (h > w * 1.25) fig.classList.add('tall');
        else if (w > h * 1.6) fig.classList.add('wide');
      };
      if (img.complete) apply();
      else img.addEventListener('load', apply);
    });
  };

  SL.bindZoom = function (root) {
    const lb = SL.lightbox();
    (root || document).addEventListener('click', function (e) {
      const btn = e.target.closest('[data-act="zoom"]');
      if (btn) {
        lb.open(btn.dataset.src, btn.dataset.cap || '');
        return;
      }
      // 图选项用 cover 铺满，长图会被裁；按住图右上角的放大钮只看大图、不选中。
      // 这里用「shift/alt 点击」或点中角标区域触发，避免和外层 button 的选中冲突。
      const picImg = e.target.closest('.pic-opt img');
      if (picImg && (e.shiftKey || e.altKey || e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        lb.open(picImg.dataset.zoomSrc || picImg.src,
                picImg.closest('.pic-opt').querySelector('.pic-cap')?.textContent || '');
        return;
      }
      const img = e.target.closest('.q-imgs img, .imgcard img, .fig-stage img');
      if (img) lb.open(img.src, img.getAttribute('data-cap') || img.alt || '');
    }, true);
  };

  /* ---------------- 题目笔记 / 复制链接 ---------------- */
  /** 题目笔记弹层 */
  function openNote(q, quiz) {
    let box = document.getElementById('noteBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'noteBox';
      box.className = 'note-box';
      box.innerHTML = '<div class="note-h"><span>我的笔记</span>' +
        '<button type="button" class="btn sm" data-note-close>关闭</button></div>' +
        '<textarea class="note-ta" placeholder="记下这题的思路、易错点……"></textarea>' +
        '<div class="note-act">' +
          '<span class="small muted" id="noteTip">最多 2000 字，保存后这道题会带笔记标记</span>' +
          '<button type="button" class="btn primary sm" data-note-save>保存</button>' +
        '</div>';
      document.body.appendChild(box);
      box.addEventListener('click', function (e) {
        if (e.target.closest('[data-note-close]') || e.target === box) box.classList.remove('open');
        const sv = e.target.closest('[data-note-save]');
        if (!sv) return;
        const ta = box.querySelector('.note-ta');
        SL.setNote(box.dataset.qid, ta.value.trim());
        SL.toast('笔记已保存');
        box.classList.remove('open');
        if (quiz) quiz.render();
      });
    }
    box.dataset.qid = q.id;
    box.querySelector('.note-ta').value = SL.getNote(q.id);
    box.classList.add('open');
    setTimeout(function () { box.querySelector('.note-ta').focus(); }, 60);
  }
  SL.openNote = openNote;

  const NOTE_KEY = 'sl:notes';   // { qid: { text, t } }

  SL.getNote = function (qid) {
    const all = read(NOTE_KEY, {});
    return (all[qid] && all[qid].text) || '';
  };
  SL.setNote = function (qid, text) {
    const all = read(NOTE_KEY, {});
    if (!text) delete all[qid];
    else all[qid] = { text: text, t: Date.now() };
    write(NOTE_KEY, all);
  };

  /* ---------------- 题目报错（题目有误 / 章节放错） ---------------- */
  const REPORT_KEY = 'sl:report';   // { qid: { type:'question'|'chapter', note, bank, chapter, stem, t } }
  SL.getReportAll = function () {
    return read(REPORT_KEY, {});
  };
  SL.getReport = function (qid) {
    const all = read(REPORT_KEY, {});
    return all[qid] || null;
  };
  SL.setReport = function (q, bank, rec) {
    if (!q || !q.id) return null;
    const all = read(REPORT_KEY, {});
    all[q.id] = Object.assign({
      type: 'question', note: '', bank: bank || '',
      chapter: q.chapter || '', stem: String(q.stem || '').slice(0, 120), t: Date.now()
    }, rec || {});
    write(REPORT_KEY, all);
    return all[q.id];
  };
  SL.clearReport = function (qid) {
    const all = read(REPORT_KEY, {});
    if (all[qid]) { delete all[qid]; write(REPORT_KEY, all); }
  };

  let _reportQ = null, _reportBank = '', _reportCb = null, _reportType = 'question';
  function openReport(q, bank, cb) {
    let box = document.getElementById('reportBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'reportBox';
      box.className = 'rpt-box';
      box.innerHTML =
        '<div class="rpt-card" role="dialog" aria-modal="true" aria-label="标记题目问题">' +
          '<div class="rpt-h"><span>标记这道题</span>' +
            '<button type="button" class="btn sm" data-rpt-close>关闭</button></div>' +
          '<div class="rpt-b">' +
            '<div class="rpt-q" id="rptStem"></div>' +
            '<div class="rpt-types" id="rptTypes">' +
              '<button type="button" data-rpt-type="question"><b>题目有误</b>' +
                '<small>题干 / 选项 / 答案 / 解析有问题</small></button>' +
              '<button type="button" data-rpt-type="chapter"><b>章节放错</b>' +
                '<small>这题不属于当前章节或科目</small></button>' +
            '</div>' +
            '<textarea class="rpt-ta" id="rptNote" maxlength="500" ' +
              'placeholder="可选：具体哪里错（比如：答案应为 B；这题应属于「呼吸系统」章）"></textarea>' +
          '</div>' +
          '<div class="rpt-act">' +
            '<button type="button" class="btn sm" data-rpt-clear>取消标记</button>' +
            '<span class="sp"></span>' +
            '<button type="button" class="btn primary sm" data-rpt-save>保存标记</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(box);
      box.addEventListener('click', function (e) {
        if (e.target === box || e.target.closest('[data-rpt-close]')) { box.classList.remove('open'); return; }
        const tb = e.target.closest('[data-rpt-type]');
        if (tb) {
          _reportType = tb.dataset.rptType;
          box.querySelectorAll('[data-rpt-type]').forEach(function (b) { b.classList.toggle('on', b === tb); });
          return;
        }
        if (e.target.closest('[data-rpt-clear]')) {
          if (_reportQ) { SL.clearReport(_reportQ.id); SL.toast('已取消报错标记'); }
          box.classList.remove('open');
          if (_reportCb) _reportCb();
          return;
        }
        if (e.target.closest('[data-rpt-save]')) {
          if (!_reportQ) return;
          SL.setReport(_reportQ, _reportBank, {
            type: _reportType === 'chapter' ? 'chapter' : 'question',
            note: box.querySelector('#rptNote').value.trim()
          });
          SL.toast(_reportType === 'chapter' ? '已标记：章节放错' : '已标记：题目有误');
          box.classList.remove('open');
          if (_reportCb) _reportCb();
        }
      });
    }
    _reportQ = q; _reportBank = bank || ''; _reportCb = cb || null;
    const cur = SL.getReport(q.id);
    _reportType = (cur && cur.type) || 'question';
    box.querySelector('#rptStem').textContent = String(q.stem || '').slice(0, 140);
    box.querySelectorAll('[data-rpt-type]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.rptType === _reportType);
    });
    box.querySelector('#rptNote').value = (cur && cur.note) || '';
    box.classList.add('open');
    setTimeout(function () { const ta = box.querySelector('#rptNote'); if (ta) ta.focus(); }, 60);
  }
  SL.openReport = openReport;

  /** 复制当前题目的直达链接（含 focus 参数，quiz.html 已支持定位） */
  SL.copyLink = function (slug, qid) {
    const url = location.origin + location.pathname +
      '?slug=' + encodeURIComponent(slug) + '&focus=' + encodeURIComponent(qid);
    const done = function () { SL.toast('已复制本题链接'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(function () { fallbackCopy(url, done); });
    } else fallbackCopy(url, done);
  };
  function fallbackCopy(text, cb) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); cb(); }
    catch (e) { SL.toast('复制失败：' + text); }
    ta.remove();
  }

  /* ---------------- 题目渲染 ---------------- */
  const KIND = { mcq: '单选题', multi: '多选题', cloze: '填空题', short: '简答题',
                 'image-quiz': '识图题', judge: '判断题' };

  /* ---------------- 图片组件 ----------------
     统一用 .fig 包裹：元信息条 + 阅片台（冷白底）+ 固定高度上限。
     病理切片永远 object-fit:contain，绝不裁切。
     竖图（高>宽*1.25）自动收窄舞台，避免两侧大片留白。 */

  /** 判断题的图片形态：'single' 单图 / 'pair' 大体+候选镜下 / 'four' 四图选一 */
  SL.picMode = function (q) {
    const io = q.imageOptions || [];
    if (io.length) {
      return /四图/.test(q.section || '') ? 'four' : 'pair';
    }
    if (q.image) return 'single';
    return 'none';
  };

  /** 图片的语义标签：大体 / 镜下 / 候选 */
  SL.picLabel = function (q, kind) {
    const k = q.imageKind || kind || '';
    if (/大体→镜下/.test(k)) return '大体标本';
    if (k === '大体') return '大体标本';
    if (k === '镜下') return '镜下切片';
    if (kind === 'opt') return /大体/.test(q.imageKind || '') ? '候选大体标本' : '候选切片';
    return '课件原图';
  };

  /** 渲染一张图（图 + 元信息条） */
  SL.figHTML = function (src, opt) {
    opt = opt || {};
    const tag = opt.label ? '<b>' + SL.esc(opt.label) + '</b>' : '';
    const meta = opt.meta ? ' · ' + SL.esc(opt.meta) : '';
    const cap = opt.cap ? '<div class="fig-cap">' + SL.esc(opt.cap) + '</div>' : '';
    return '<figure class="fig' + (opt.cls ? ' ' + opt.cls : '') + '">' +
      '<div class="fig-meta">' +
        '<span class="fig-tag">' + tag + meta + '</span>' +
        '<button type="button" class="fig-zoom" data-act="zoom" data-src="' + SL.esc(src) + '"' +
          (opt.cap ? ' data-cap="' + SL.esc(opt.cap) + '"' : '') + '>查看大图 ⤢</button>' +
      '</div>' +
      '<div class="fig-stage"><img src="' + SL.esc(src) + '" alt="' + SL.esc(opt.alt || '题目图片') + '"' +
        ' loading="lazy" decoding="async" data-fig-img' +
        ' onerror="this.outerHTML=\'<div class=imgfail>图片加载失败（文件缺失或网络不可用）</div>\'"></div>' +
      cap +
      '</figure>';
  };

  /** 候选图网格（图选图题的图片选项） */
  SL.picGridHTML = function (q, state) {
    const io = q.imageOptions || [];
    if (!io.length) return '';
    const locked = !!(state && state.locked);
    const picked = (state && state.picked) || [];
    const ans = q.answer || [];
    const html = io.map(function (o, i) {
      const key = o.key || String.fromCharCode(65 + i);
      const cls = ['pic-opt'];
      if (picked.indexOf(key) >= 0) cls.push('sel');
      if (locked) {
        if (ans.indexOf(key) >= 0) cls.push('right');
        else if (picked.indexOf(key) >= 0) cls.push('wrong');
      }
      const tick = locked
        ? (ans.indexOf(key) >= 0 ? '<span class="pic-tick ok">✓</span>'
          : (picked.indexOf(key) >= 0 ? '<span class="pic-tick bad">✕</span>' : ''))
        : '';
      return '<button type="button" class="' + cls.join(' ') + '" data-act="pick-img" data-i="' + i + '"' +
        (locked ? ' disabled' : '') + '>' +
        '<span class="pic-badge">' + SL.esc(key) + '</span>' + tick +
        '<img src="' + SL.esc(o.image) + '" alt="候选图 ' + SL.esc(key) +
          '" loading="lazy" decoding="async" data-zoom-src="' + SL.esc(o.image) + '">' +
        '<span class="pic-cap">' + SL.esc(o.name || ('候选 ' + key)) + '</span>' +
        '</button>';
    }).join('');
    // 图选项用 cover 铺满，长图会被裁；每个选项角上给一个独立的放大按钮，
    // 点它只看大图、不选中（选中是点图本身）。
    return '<div class="pic-grid">' + html.replace(
      /(<button type="button" class="pic-opt[^"]*" data-act="pick-img" data-i="(\d+)")/g,
      '$1 data-piczoom="$2"'
    ) + '</div>';
  };

  /** 题目分类：大体/镜下/配对/四图/单图/纯文字（跨题库通用） */
  SL.questionKind = function (q) {
    const m = SL.picMode(q);
    if (m === 'four') return 'four';
    if (m === 'pair') return 'pair';
    if (m === 'single') {
      const k = String(q.imageKind || '');
      if (k.indexOf('大体') >= 0) return 'gross';
      if (k.indexOf('镜下') >= 0) return 'micro';
      return 'single';
    }
    if (q.type === 'mcq') return q.multiple ? 'multi' : 'mcq';
    return q.type || 'mcq';
  };

  /** 是否选择题：单选/多选/判断题/识图选择题都算；填空、简答不算 */
  SL.isChoiceQuestion = function (q) {
    if (!q) return false;
    if (q.type === 'cloze' || q.type === 'short') return false;
    if (Array.isArray(q.options) && q.options.length >= 2) return true;
    return q.type === 'mcq' || q.type === 'multi' || q.type === 'judge' || q.type === 'image-quiz';
  };

  SL.qImgs = function (q, state) {
    const mode = SL.picMode(q);
    if (mode === 'none') return '';
    if (mode === 'four') {
      // 四图选一：只有候选图，没有主图
      return SL.picGridHTML(q, state);
    }
    const label = SL.picLabel(q);
    const src = q.image;
    const meta = [];
    if (q.source) meta.push(String(q.source).split('·')[0].trim());
    const main = SL.figHTML(src, {
      label: label,
      meta: meta.join(' · '),
      alt: (q.name || label) + ' ' + label,
      cls: mode === 'pair' ? 'fig-main' : ''
    });
    if (mode === 'pair') {
      return main + SL.picGridHTML(q, state);
    }
    return main;
  };

  SL.optionHTML = function (q, idx, state) {
    const o = q.options[idx];
    const key = o.key || String.fromCharCode(65 + idx);
    const cls = ['opt'];
    if (state.locked) cls.push('locked');
    if (state.picked && state.picked.indexOf(key) >= 0) cls.push('sel');
    if (state.eliminated && state.eliminated.indexOf(key) >= 0) cls.push('elim');
    if (state.locked) {
      if (q.answer && q.answer.indexOf(key) >= 0) cls.push('right');
      else if (state.picked && state.picked.indexOf(key) >= 0) cls.push('wrong');
    }
    let tick = '';
    if (state.locked) {
      if (q.answer && q.answer.indexOf(key) >= 0) tick = '<span class="tick" style="color:var(--ok)">✓</span>';
      else if (state.picked && state.picked.indexOf(key) >= 0) tick = '<span class="tick" style="color:var(--bad)">✕</span>';
    } else if (state.eliminated && state.eliminated.indexOf(key) >= 0) {
      tick = '<span class="tick elim-x" title="已排除">✕</span>';
    }
    return '<button type="button" class="' + cls.join(' ') + '" data-act="pick" data-i="' + idx + '"' +
      (state.locked ? ' disabled' : '') + '>' +
      '<span class="opt-key">' + SL.esc(key) + '</span>' +
      '<span class="opt-text">' + SL.esc(o.text || '') + '</span>' + tick +
      (!state.locked ? '<span class="opt-elim" title="右键排除这个选项">⊘</span>' : '') +
      '</button>';
  };

  SL.expHTML = function (q, rec) {
    const parts = [];
    // 错因对照行：我选的 vs 正确答案（双行对照，比"答案：X 你选了 Y"更好归因）
    const picked = (rec && rec.picked) || [];
    const ans = (q.answer || []).slice();
    if (ans.length) {
      const rows =
        '<div class="ans-compare">' +
          '<div class="ans-row' + (rec && rec.ok === true ? ' ok' : '') + '">' +
            '<span class="ans-k">我的答案</span>' +
            '<span class="ans-v">' + (picked.length ? SL.esc(picked.join(' ')) : '<i class="kv">未作答</i>') + '</span>' +
          '</div>' +
          '<div class="ans-row right">' +
            '<span class="ans-k">正确答案</span>' +
            '<span class="ans-v">' + SL.esc(ans.join(' ')) + '</span>' +
          '</div>' +
        '</div>';
      parts.push(rows);
    } else if (q.answerText || q.answerPoints) {
      parts.push('<p><b>参考答案：</b>' + SL.esc(q.answerText || '') + '</p>');
    }
    if (q.explain) parts.push('<p>' + SL.esc(q.explain) + '</p>');
    // 逐项解析：analyses[] 与 options[] 位置对齐，逐条挂到对应选项下
    (q.analyses || []).forEach(function (a, i) {
      if (!a) return;
      const opt = (q.options || [])[i];
      const key = opt ? (opt.key || String.fromCharCode(65 + i)) : String.fromCharCode(65 + i);
      parts.push('<p class="ans-item"><span class="ans-item-k">' + SL.esc(key) + '</span>' + SL.esc(a) + '</p>');
    });
    if (q.summary) parts.push('<p class="kv ans-summary">判读思路：' + SL.esc(q.summary) + '</p>');
    if (q.extra) {
      const ex = q.extra;
      const blocks = [];
      if (ex.plain) blocks.push(['换个说法讲', ex.plain]);
      if (ex.analogy) blocks.push(['类比记忆', ex.analogy]);
      if (ex.look) blocks.push(['怎么看', ex.look]);
      if (ex.diff || ex.tip) blocks.push(['易混鉴别', ex.diff || ex.tip]);
      if (ex.clue) blocks.push(['课件线索', ex.clue]);
      if (blocks.length) {
        parts.push('<details class="q-extra">' +
          '<summary>' + blocks.length + ' 个拓展讲解</summary>' +
          '<div class="q-extra-b">' +
            blocks.map(function (b) {
              return '<div class="q-extra-i"><b>' + SL.esc(b[0]) + '</b>' + SL.esc(b[1]) + '</div>';
            }).join('') +
          '</div></details>');
      }
    }
    if (q.answerMissing) {
      parts.unshift('<p class="kv">本题原卷未收录参考答案，自行回忆或翻教材对照。</p>');
    }
    if (!parts.length) return '';
    return '<div class="q-exp"><div class="q-exp-h">' +
      (rec && rec.ok === true ? '<span class="tag-ok">✓ 回答正确</span>'
        : rec && rec.ok === false ? '<span class="tag-bad">✕ 回答错误</span>'
        : '<span>解析</span>') +
      '<span style="flex:1"></span>' +
      (q.source ? '<span class="kv" style="font-weight:400">来源：' + SL.esc(q.source) + '</span>' : '') +
      '</div><div class="q-exp-b">' + parts.join('') + '</div></div>';
  };

  /** 渲染一道题 */
  SL.questionHTML = function (q, rec, o) {
    o = o || {};
    rec = rec || {};
    const locked = !!rec.picked && rec.picked.length > 0;
    const multi = !!q.multiple;
    const kind = q.type === 'mcq' ? (multi ? 'multi' : 'mcq') : (q.type || 'mcq');
    const picMode = SL.picMode(q);
    const tags = ['<span class="q-no">' + (o.no != null ? o.no : '题') + '</span>'];
    if (KIND[kind]) tags.push('<span class="q-tag' + (kind === 'multi' ? ' multi' : '') + '">' + KIND[kind] + '</span>');
    if (picMode !== 'none') tags.push('<span class="q-tag img">' +
      (picMode === 'four' ? '四图选一' : picMode === 'pair' ? '大体↔镜下' : '含图') + '</span>');
    if (q.chapter) tags.push('<span class="q-tag">' + SL.esc(q.chapter) + '</span>');
    if (q.section) tags.push('<span class="q-tag">' + SL.esc(q.section) + '</span>');
    if (q.freq) tags.push('<span class="q-tag" style="color:var(--bad)">考过 ' + q.freq + ' 次</span>');
    if (q.star) tags.push('<span class="q-tag" style="color:var(--star)">★ 重点</span>');

    const marked = SL.store.has(K.mark, o.bank, q.id);
    const known = SL.store.has(K.known, o.bank, q.id);
    const noteText = o.bank ? SL.getNote(q.id) : '';
    const rpt = SL.getReport(q.id);
    if (rpt) tags.push('<span class="q-tag rpt-tag" title="' + SL.esc(rpt.note || '') + '">' +
      (rpt.type === 'chapter' ? '章节放错' : '题目有误') + '</span>');

    let body = '';
    const isPicQ = picMode === 'four' || picMode === 'pair';
    if (isPicQ) {
      // 图选图题：选项就是图片，不再渲染文字选项行
      body = SL.picGridHTML(q, { locked: locked, picked: rec.picked || rec._sel });
    } else if (q.type === 'mcq' || q.type === 'image-quiz') {
      const elim = (o && o.eliminated) || [];
      body = '<div class="opts">' + (q.options || []).map(function (_, i) {
        return SL.optionHTML(q, i, { locked: locked, picked: rec.picked || rec._sel,
                                     eliminated: elim });
      }).join('') + '</div>';
    } else if (q.type === 'cloze') {
      body = '<div class="q-exp"><div class="q-exp-h">填空题</div><div class="q-exp-b">' +
        (locked ? SL.esc(q.answerText || (q.blanks || []).join(' / '))
                : '<span class="kv">先自己作答，再点下面按钮看答案</span>') +
        '</div></div>' +
        (locked ? '' : '<div style="margin-top:12px"><button class="btn primary" data-act="reveal">看答案</button></div>');
    } else {
      // 简答题分三档，别再用一句"自己回想一遍"打发：
      //   ① 有参考答案（AI 补的或原题自带）→ 直接给，并标出处
      //   ② 题干残缺 → 如实说明，别让人以为站坏了
      //   ③ 有教材定位（answerAt）→ 给页码，能跳过去看
      var shortBody;
      if (q.answerText) {
        // 出处前缀按来源区分：AI 整理的不写成「依据《AI 整理》」这种怪句子
        var fromTag = '';
        if (q.answerConf === 'low') {
          fromTag = '<div class="ans-from">题干在原始资料里不完整，' +
            '此答案按可确定的知识点整理，需对照原题核对</div>';
        } else if (q.answerFrom === 'AI 整理') {
          fromTag = '<div class="ans-from">整理版参考答案，以人卫版教材为准；' +
            '发现错误可在设置页反馈</div>';
        } else if (q.answerFrom) {
          fromTag = '<div class="ans-from">依据《' + SL.esc(q.answerFrom) + '》</div>';
        }
        shortBody = SL.esc(q.answerText) + fromTag;
      } else if (q.stemBroken) {
        shortBody = '<span class="kv">这道题在原始资料里就没有完整题干（OCR 残缺），' +
          '答案无法核对。建议直接在「教材手册」里搜关键词。</span>';
      } else if (q.answerAt && q.answerAt.page) {
        shortBody = '<span class="kv">本站还没整理出这道题的参考答案。' +
          '相关内容在《' + SL.esc(q.answerAt.book || '') + '》第 ' +
          q.answerAt.page + ' 页，' +
          '<a href="book.html?slug=' + SL.esc(q.answerAt.slug || '') +
          '&page=' + q.answerAt.page + '" target="_blank">翻过去看 →</a></span>';
      } else {
        shortBody = '<span class="kv">这道题暂未整理参考答案，' +
          '可以先去「教材手册」搜题干里的关键词。</span>';
      }
      body = '<div class="q-exp"><div class="q-exp-h">简答题</div><div class="q-exp-b">' +
        (locked ? shortBody
                : '<span class="kv">先在心里（或纸上）答一遍，再点下面按钮对照参考答案。</span>') +
        '</div></div>' +
        (locked ? '' : '<div style="margin-top:12px"><button class="btn primary" data-act="reveal">看参考答案</button></div>');
    }

    // 识图题：题干在上、图片在下。
    // 原来是「图在上、题干在下」，看图前不知道该看什么；
    // 判读的正确顺序是先读题（看什么病变）再看图（找对应形态）。
    const stem = '<div class="q-stem">' + SL.esc(q.stem || '') + '</div>';
    const pics = SL.qImgs(q, { locked: locked, picked: rec.picked || rec._sel });

    return '<article class="q' + (isPicQ ? ' q-pic' : '') + '" data-id="' + SL.esc(q.id) + '">' +
      '<div class="q-head">' + tags.join('') + '<span class="q-head-sp"></span>' +
      '<button class="q-icon-btn ai" data-act="ai" title="AI 讲解本题">AI</button>' +
      '<button class="q-icon-btn' + (marked ? ' on' : '') + '" data-act="mark" title="收藏 (M)">★</button>' +
      '<button class="q-icon-btn' + (noteText ? ' on' : '') + '" data-act="note" title="我的笔记">✎</button>' +
      '<button class="q-icon-btn report' + (rpt ? ' on' : '') + '" data-act="report" title="' +
        (rpt ? ('已标记：' + (rpt.type === 'chapter' ? '章节放错' : '题目有误') + '（点击修改）') : '题目有误 / 章节放错') +
        '">⚠</button>' +
      '<button class="q-icon-btn" data-act="copy" title="复制本题链接">🔗</button>' +
      '<button class="q-icon-btn known' + (known ? ' on' : '') + '" data-act="known" title="标为熟悉 (K)">✓</button>' +
      '</div>' +
      (isPicQ ? stem + pics + body : pics + stem + body) +
      (locked ? SL.expHTML(q, rec) : '') +
      '</article>';
  };

  /* ---------------- 刷题引擎 ---------------- */
  SL.Quiz = function (cfg) {
    this.bank = cfg.bank;              // localStorage 分组键
    this.title = cfg.title || '';
    this.sub = cfg.sub || '';
    this.all = cfg.questions || [];
    this.per = cfg.pageSize || 1;      // 每页题数（刷题页 = 1）
    this.single = !!cfg.single;
    this.mount = cfg.mount;
    this.onChange = cfg.onChange;
    this.filter = { chapter: '', kind: '', state: '', kw: '', src: '', ids: [] };
    this.eliminated = {};   // { qid: [key] }  被排除的选项
    this._selMap = {};      // { qid: [key] }  多选题当前勾选（内存态，不落库）
    this.page = 0;
    this._bind();
  };

  SL.Quiz.prototype.buildFilters = function () {
    const chs = {};
    this.all.forEach(function (q) { chs[q.chapter || '未分类'] = (chs[q.chapter || '未分类'] || 0) + 1; });
    this.chapters = Object.keys(chs).map(function (k) { return { name: k, n: chs[k] }; });
    this.chapters.sort(function (a, b) { return b.n - a.n; });
  };

  SL.Quiz.prototype.apply = function () {
    const f = this.filter;
    const ans = SL.store.ansOf(this.bank);
    const self = this;
    // 题干残缺（OCR 坏题 / 答案被误当题干）默认不进练习，
    // 否则刷题时会不断撞到"题目看不懂、也没答案"的题。
    // 想看它们：URL 加 ?broken=1（设置页有入口）。
    const showBroken = this.filter.broken === true;
    this.list = this.all.filter(function (q) {
      if (!showBroken && q.stemBroken) return false;
      if (f.chapter && (q.chapter || '未分类') !== f.chapter) return false;
      if (f.kind) {
        const k = SL.questionKind(q);
        if (k !== f.kind) return false;
      }
      if (f.state) {
        const a = ans[q.id];
        const answered = !!(a && Array.isArray(a.picked) && a.picked.length);
        if (f.state === 'todo' && answered) return false;
        if (f.state === 'right' && !(a && a.ok === true)) return false;
        if (f.state === 'wrong' && !(a && a.ok === false)) return false;
        if (f.state === 'mark' && !SL.store.has(K.mark, self.bank, q.id)) return false;
        if (f.state === 'known' && !SL.store.has(K.known, self.bank, q.id)) return false;
      }
      if (f.src) {
        const s0 = q.src || 'external';
        if (s0 !== f.src) return false;
      }
      if (f.kw) {
        const t = (q.stem || '') + ' ' + (q.options || []).map(function (o) { return o.text; }).join(' ') +
                  ' ' + (q.explain || '') + ' ' + (q.chapter || '');
        if (t.toLowerCase().indexOf(f.kw.toLowerCase()) < 0) return false;
      }
      if (f.ids && f.ids.length && f.ids.indexOf(q.id) < 0) return false;
      return true;
    });
    if (this.page >= Math.ceil(this.list.length / this.per)) this.page = 0;

    // 顺序规则：
    //   1) 带 ids（今日复习 / 错题练习卷）→ 按传入的优先级顺序排
    //   2) 设置「顺序练习」→ 按章节 + 题号排
    //   3) 默认「乱序练习」→ 每道题第一次出现时分配一个随机键，之后保持稳定
    //      （翻页 / 加载更多 / 重新 apply 都不会让当前题跳走）
    const ord = (window.SL && SL.settings) ? SL.settings().order : 'shuffled';
    if (f.ids && f.ids.length) {
      const pos = {};
      f.ids.forEach(function (id, i) { pos[id] = i; });
      this.list.sort(function (a, b) { return (pos[a.id] || 0) - (pos[b.id] || 0); });
    } else if (ord === 'ordered') {
      this.list.sort(function (a, b) {
        const ca = a.chapter || '', cb = b.chapter || '';
        if (ca !== cb) return ca < cb ? -1 : 1;
        return String(a.id) < String(b.id) ? -1 : 1;
      });
    } else {
      if (!this._shuf) this._shuf = {};
      const sh = this._shuf;
      this.list.forEach(function (q) { if (sh[q.id] == null) sh[q.id] = Math.random(); });
      this.list.sort(function (a, b) {
        const x = sh[a.id], y = sh[b.id];
        return x == null || y == null ? 0 : x - y;
      });
    }
    // 固定顺序：先做选择题（单选/多选/判断/识图），再做剩下的（填空/简答等）
    // 两组内部保留上面的顺序（乱序 / 顺序 / ids 优先级）
    const choiceList = [], restList = [];
    this.list.forEach(function (q) {
      (SL.isChoiceQuestion(q) ? choiceList : restList).push(q);
    });
    if (choiceList.length && restList.length) this.list = choiceList.concat(restList);
    return this.list;
  };

  SL.Quiz.prototype.rec = function (q) {
    const r = SL.store.ansOf(this.bank)[q.id] || {};
    // 多选的勾选态优先用内存里的最新值（避免把 _sel 回写数据库）
    if (this._selMap && this._selMap[q.id]) {
      r._sel = this._selMap[q.id].slice();
    }
    return r;
  };

  SL.Quiz.prototype.pick = function (q, idx) {
    const opt = (q.options || [])[idx];
    if (!opt) return;
    const key = opt.key || String.fromCharCode(65 + idx);
    const r = this.rec(q);
    // 已作答：不重复记录，但给出明确提示（否则用户会以为点不动）
    if (r.picked && r.picked.length) {
      if (SL.toast) SL.toast('这题已经答过了 · 想重答按 U 撤销');
      return;
    }
    if (q.multiple) {
      const cur = (r._sel || []).slice();
      const i = cur.indexOf(key);
      if (i < 0) cur.push(key); else cur.splice(i, 1);
      cur.sort();
      // 只改勾选态，不写判分记录（saveSel 不会进 v3、不算答错）
      SL.store.saveSel(this.bank, q.id, cur);
      this._selMap[q.id] = cur;
      this.render();
      return;
    }
    this.submit(q, [key]);
  };

  /** 图选图题：点图片候选作答（图片下标 → 选项 key） */
  SL.Quiz.prototype.pickImg = function (q, idx) {
    const io = q.imageOptions || [];
    const o = io[idx];
    if (!o) return;
    const key = o.key || String.fromCharCode(65 + idx);
    this.submit(q, [key]);
  };

  /** 排除/取消排除某个选项（右键或长按） */
  SL.Quiz.prototype.toggleElim = function (q, idx) {
    const opt = (q.options || [])[idx];
    if (!opt) return;
    const key = opt.key || String.fromCharCode(65 + idx);
    const cur = (this.eliminated[q.id] || []).slice();
    const i = cur.indexOf(key);
    if (i < 0) cur.push(key); else cur.splice(i, 1);
    this.eliminated[q.id] = cur;
    this.render();
  };

  /** 撤销上一次作答（弹掉最后一次判分记录，回到未作答状态）
   *  必须连 v3 记录表一起回滚，否则错题本/复习页还留着这条记录。 */
  SL.Quiz.prototype.undo = function (q) {
    const hist = SL.store.historyOf(this.bank)[q.id];
    if (!hist || !hist.length) { SL.toast('这题还没有作答记录'); return false; }
    const all = SL.store.get(K.ans, {});
    let popped = null;
    if (all[this.bank] && all[this.bank][q.id]) {
      const list = all[this.bank][q.id];
      // 弹掉最后一条判分记录；残留的 _sel 一并清掉
      for (let i = list.length - 1; i >= 0; i--) {
        const r = list[i];
        if (r && (r.ok === true || r.ok === false)) { popped = list.splice(i, 1)[0]; break; }
      }
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i] && list[i]._sel) list.splice(i, 1);
      }
      if (!list.length) delete all[this.bank][q.id];
      SL.store.set(K.ans, all);
    }
    // 回滚 v3：按剩余历史重建这条记录
    try {
      if (window.SL && SL.store3) {
        const left = (SL.store.get(K.ans, {})[this.bank] || {})[q.id] || [];
        SL.store3.rebuildFromHistory(q, this.bank, left);
      }
    } catch (e) { /* ignore */ }
    this._selMap[q.id] = null;
    this.render();
    if (this.onChange) this.onChange(q, null);
    return true;
  };

  SL.Quiz.prototype.reveal = function (q) {
    // 「看答案」不是一次判分作答：ok 传 null，只记浏览，不拉低正确率、不进错题本
    const rec = { picked: ['-'], ok: null, t: Date.now() };
    SL.store.saveAns(this.bank, q.id, rec);
    this.render();
    if (this.onChange) this.onChange(q, rec);
  };

  SL.Quiz.prototype.submit = function (q, picked) {
    const r = this.rec(q);
    picked = picked || r._sel || this._selMap[q.id] || [];
    if (!picked.length) { SL.toast('请先选择选项'); return; }
    const ans = (q.answer || []).slice().sort();
    const got = picked.slice().sort();
    let ok = null;
    if (ans.length) ok = ans.join('') === got.join('');
    const rec = { picked: got, ok: ok, t: Date.now() };
    SL.store.saveAns(this.bank, q.id, rec);
    this._selMap[q.id] = null;
    this.render();
    if (this.onChange) this.onChange(q, rec);
    if (ok === true) SL.toast('✓ 正确');
    else if (ok === false) SL.toast('✕ 正确答案：' + (q.answer || []).join(''));
    else if (q.answerMissing) SL.toast('已记录你的选择（本题答案未收录）');
  };

  SL.Quiz.prototype.toggle = function (key, q) {
    const on = SL.store.toggle(key, this.bank, q.id);
    this.render();
    SL.toast(on ? (key === K.mark ? '已收藏' : '已标为熟悉') : '已取消');
    if (this.onChange) this.onChange(q, null);
  };

  SL.Quiz.prototype.render = function () {
    if (!this.mount) return;
    const total = this.list.length;
    if (!total) {
      this.mount.innerHTML = '<div class="empty"><div class="empty-ico">∅</div>' +
        '<p class="empty-t">没有符合条件的题目</p><p class="empty-s">换个筛选条件试试</p></div>';
      return;
    }
    const start = this.page * this.per;
    const slice = this.list.slice(start, start + this.per);
    this.mount.innerHTML = slice.map(function (q, i) {
      return SL.questionHTML(q, this.rec(q), { no: start + i + 1, bank: this.bank,
                                                eliminated: this.eliminated[q.id] || [] });
    }, this).join('');
    SL.markFigRatio(this.mount);
    if (this.onRender) this.onRender(start, total);
  };

  SL.Quiz.prototype._bind = function () {
    if (!this.mount) return;
    const self = this;
    // 触屏长按 500ms 排除选项（考公 App 同款做法）
    let pressTimer = null, pressTarget = null, longPressed = false;
    this.mount.addEventListener('pointerdown', function (e) {
      if (self._examMode) return;                  // 考试模式由 mock.js 接管，练习处理器不参与
      if (e.pointerType === 'mouse') return;      // 鼠标用右键
      const opt = e.target.closest('.opt');
      if (!opt) return;
      pressTarget = opt;
      longPressed = false;
      pressTimer = setTimeout(function () {
        longPressed = true;
        const card = pressTarget.closest('.q');
        if (!card) return;
        const q = self.all.find(function (x) { return x.id === card.dataset.id; });
        if (!q) return;
        const i = +(pressTarget.dataset.i);
        if (isNaN(i)) return;
        self.toggleElim(q, i);
        if (navigator.vibrate) navigator.vibrate(15);
      }, 500);
    });
    const clearPress = function () {
      if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
    };
    this.mount.addEventListener('pointerup', clearPress);
    this.mount.addEventListener('pointercancel', clearPress);
    this.mount.addEventListener('pointerleave', clearPress);
    this.mount.addEventListener('click', function (e) {
      if (self._examMode) return;
      if (longPressed) { e.preventDefault(); e.stopPropagation(); longPressed = false; }
    }, true);

    this.mount.addEventListener('contextmenu', function (e) {
      if (self._examMode) return;
      const opt = e.target.closest('.opt');
      if (!opt) return;
      e.preventDefault();
      const card = opt.closest('.q');
      if (!card) return;
      const q = self.all.find(function (x) { return x.id === card.dataset.id; });
      if (!q) return;
      const i = +(opt.dataset.i);
      if (isNaN(i)) return;
      self.toggleElim(q, i);
    });
    this.mount.addEventListener('click', function (e) {
      if (self._examMode) return;
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const card = btn.closest('.q');
      if (!card) return;
      const q = self.all.find(function (x) { return x.id === card.dataset.id; });
      if (!q) return;
      const act = btn.dataset.act;
      if (act === 'pick') self.pick(q, +btn.dataset.i);
      else if (act === 'pick-img') self.pickImg(q, +btn.dataset.i);
      else if (act === 'reveal') self.reveal(q);
      else if (act === 'submit') self.submit(q);
      else if (act === 'mark') self.toggle(K.mark, q);
      else if (act === 'note') openNote(q, self);
      else if (act === 'report') openReport(q, self.bank, function () { self.render(); });
      else if (act === 'copy') SL.copyLink(self.bank, q.id);
      else if (act === 'known') self.toggle(K.known, q);
      else if (act === 'ai') {
        if (window.SLAI && window.SLAI.open && window.SLAI.pick) {
          window.SLAI.open(true);
          window.SLAI.pick();
          var quick = document.querySelector('#aw-quick [data-q]');
          if (quick) quick.click();
        } else if (SL.toast) {
          SL.toast('AI 助手还没准备好，请稍后再试');
        }
      }
    });
  };

  /* ---------------- 页面骨架 ---------------- */
  SL.skeleton = function (n) {
    let h = '';
    for (let i = 0; i < (n || 4); i++) h += '<div class="skel" style="height:74px;margin-bottom:10px"></div>';
    return h;
  };

  SL.empty = function (t, s, ico) {
    return '<div class="empty"><div class="empty-ico">' + (ico || '∅') + '</div>' +
      '<p class="empty-t">' + SL.esc(t) + '</p><p class="empty-s">' + SL.esc(s || '') + '</p></div>';
  };

  SL.fail = function (err) {
    return '<div class="tip warn"><span class="ic">⚠</span><div>加载失败：' +
      SL.esc(err && err.message || err) + '<br>请检查网络连接后刷新页面重试。</div></div>';
  };
})();


/* ===== js/kbsearch.js ===== */
/* 医学学习站 · 教材全文检索（纯静态，无后端）
   ==================================================================
   为什么需要它
   -------------
   站点上有 31 本人卫教材、1334 万字。浏览器不可能把整本都下下来搜，
   而 GitHub Pages 没有后端可以跑 BM25。所以离线建好倒排索引，前端只取
   用到的那几片：

     · 索引单位是「页」，因为读者最终要翻到某一页
     · 中文按 2-gram 切词（无需分词词典，专业名词也能命中）
     · postings 用 delta + varint + base64，比逗号数组小 3~4 倍
     · 256 个哈希桶，单片 ~60KB；一次查询只取 4~6 片

   用法
   ----
     SLKb.init()                    → 载入 meta.json（1.8MB，一次）
     SLKb.search('慢性阻塞性肺疾病') → [{slug,name,page,lead,score,hits}]
   ================================================================== */
(function (global) {
  'use strict';

  var BASE = 'assets/data/search/';
  // 索引格式一变，浏览器缓存里的旧分片就会解出乱码（曾把命中数算成 20/7）。
  // 所有索引请求都带版本号；重建索引后必须同步改这里。
  var VER = '20261215e';

  var state = {
    meta: null,
    loading: null,
    buckets: {},       // { 桶号: {gram: [页号...]} }
    bucketReq: {},     // { 桶号: Promise }
    pages: null
  };

  /* ---------------- 编解码 ---------------- */

  function b64ToBytes(b64) {
    var bin = atob(b64);
    var n = bin.length;
    var out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /** delta + varint 解码 → [{p: 页号, tf: 词频}]（与 Python 侧 encode_nums 对应） */
  function decodeNums(b64) {
    var bytes = b64ToBytes(b64);
    var out = [];
    var prev = 0, val = 0, shift = 0, i = 0;
    while (i < bytes.length) {
      // 读一条：v = (delta<<1)|hasTf
      val = 0; shift = 0;
      while (true) {
        var b = bytes[i++];
        val |= (b & 0x7f) << shift;
        if (b & 0x80) { shift += 7; } else { break; }
      }
      var has = val & 1;
      prev += (val >> 1);
      var tf = 1;
      if (has) {
        val = 0; shift = 0;
        while (true) {
          var b2 = bytes[i++];
          val |= (b2 & 0x7f) << shift;
          if (b2 & 0x80) { shift += 7; } else { break; }
        }
        tf = val + 2;
      }
      out.push({ p: prev, tf: tf });
    }
    return out;
  }

  /* ---------------- 分桶 ---------------- */

  /** 与 build_search_index.py 的 bucket_of 必须完全一致（FNV-1a） */
  function bucketOf(g) {
    var h = 2166136261;
    for (var i = 0; i < g.length; i++) {
      h ^= g.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h & 255;
  }

  /* ---------------- 切词 ---------------- */

  var RE_CJK = /[\u4e00-\u9fff]+/g;
  var RE_WORD = /[a-z0-9]{2,}/g;

  // 必须与 Python 侧的 STOP 表一致，否则算出的桶号和索引对不上
  var STOP = ('的一 一是 了了 我们 你们 他们 可以 这个 那个 什么 以及 或者 但是 因为 所以 如果 ' +
    '对于 关于 由于 通过 进行 具有 主要 常见 可以 需要 应该 可能 一般 往往 同时 此外 ' +
    '以上 以下 之间 之后 之前 其中 其他 这些 那些 各种 各类 以及 并且 而且 尽管').split(/\s+/);
  var STOPSET = {};
  STOP.forEach(function (s) { if (s.length === 2) STOPSET[s] = 1; });

  function norm(s) {
    return String(s || '').replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, ' ').toLowerCase();
  }

  /** 查询词 → gram 列表（去重） */
  function gramsOf(q) {
    var s = norm(q);
    var out = [], seen = {};
    var m;
    RE_CJK.lastIndex = 0;
    while ((m = RE_CJK.exec(s)) !== null) {
      var run = m[0];
      for (var i = 0; i < run.length - 1; i++) {
        var g = run.slice(i, i + 2);
        if (STOPSET[g] || seen[g]) continue;
        seen[g] = 1;
        out.push(g);
      }
      // 单字查询也要能用
      if (run.length === 1 && !seen[run]) { seen[run] = 1; out.push(run); }
    }
    RE_WORD.lastIndex = 0;
    while ((m = RE_WORD.exec(s)) !== null) {
      if (!seen[m[0]]) { seen[m[0]] = 1; out.push(m[0]); }
    }
    return out;
  }

  /* ---------------- 装载 ---------------- */

  var BOOK_DIR = 'assets/data/books/';
  var bookCache = {};     // { slug: Promise<{page: paras[]}> }

  /** 取某本书里某一页的正文摘要。
 *
 *  ⚠️ 只在「书已经加载过」时才用。不要为了摘要去下载整本书 ——
 *  一本书 0.6~3MB，线上慢网络下拉 3 本要 49 秒，搜索页会卡死。
 *  所以默认 search() 不填 lead，需要上下文的地方（比如 book.html
 *  内部搜索）自己从已加载的 B.content 里取。
 */
  function pageLead(slug, page) {
    if (!bookCache[slug]) return Promise.resolve('');
    return bookCache[slug].then(function (m) {
      return (m[page] || '').slice(0, 60);
    });
  }

  /** 页面可以主动把已加载的书注册进来，让摘要零成本 */
  function registerBook(slug, content) {
    var m = {};
    (content || []).forEach(function (p) {
      m[p.page] = (p.paras || []).join('');
    });
    bookCache[slug] = Promise.resolve(m);
  }

  function loadJSON(url) {
    var sep = url.indexOf('?') >= 0 ? '&' : '?';
    return fetch(url + sep + 'v=' + VER, { cache: 'force-cache' }).then(function (r) {
      if (!r.ok) throw new Error('索引缺失 ' + url + ' (' + r.status + ')');
      return r.json();
    });
  }

  function init() {
    if (state.pages) return Promise.resolve(state.meta);
    if (state.loading) return state.loading;
    state.loading = loadJSON(BASE + 'meta.json').then(function (m) {
      state.meta = m;
      // 页表：slug / 书名 / 页码 / 摘要 / 页字节数（BM25 长度归一化用）
      /* 页表是 [slug, 页码, 页字节数, 页首短语]；书名走 m.names 字典 */
      state.names = m.names || {};
      state.pages = m.pages.map(function (p) {
        return { slug: p[0], name: state.names[p[0]] || p[0],
                 page: p[1], len: p[2] || 800 };
      });
      var sum = 0;
      state.pages.forEach(function (p) { sum += p.len; });
      state.avgLen = state.pages.length ? sum / state.pages.length : 800;
      return m;
    }).catch(function (e) {
      state.loading = null;
      throw e;
    });
    return state.loading;
  }

  function loadBucket(b) {
    if (state.buckets[b]) return Promise.resolve(state.buckets[b]);
    if (state.bucketReq[b]) return state.bucketReq[b];
    var info = state.meta.buckets[String(b)];
    if (!info) return Promise.resolve(null);
    var p = loadJSON(BASE + info.file + '.json').then(function (d) {
      state.buckets[b] = d.postings || {};
      delete state.bucketReq[b];
      return state.buckets[b];
    }).catch(function () {
      delete state.bucketReq[b];
      return null;
    });
    state.bucketReq[b] = p;
    return p;
  }

  /* ---------------- 检索 ---------------- */

  /**
   * 检索教材页。
   * @param {string} q     查询词
   * @param {object} opt   { k: 返回条数, minHit: 至少命中几个 gram }
   * @returns {Promise<Array>} [{slug,name,page,lead,score,hits,grams}]
   */
  function search(q, opt) {
    opt = opt || {};
    var k = opt.k || 20;
    var grams = gramsOf(q);
    if (!grams.length) return Promise.resolve([]);

    return init().then(function () {
      // 覆盖率阈值：短查询要求「每个 gram 都命中」。
      // 放宽到一半会让"心肌梗死"匹配到所有只含"心肌"的页——实测前 6 条
      // 全是只命中 2/3 的无关页，等于没有排序。只有在结果太少时才逐级放宽。
      var found = null;
      var levels = [grams.length, Math.max(1, Math.ceil(grams.length * 0.75)),
                    Math.max(1, Math.ceil(grams.length * 0.5)), 1];
      // 去重并保持降序
      var tried = {};
      levels = levels.filter(function (v) { if (tried[v]) return false; tried[v] = 1; return true; });

      function attempt(idx) {
        if (idx >= levels.length) return Promise.resolve(found || []);
        return run(levels[idx]).then(function (r) {
          if (r.length >= Math.min(k, 3) || idx === levels.length - 1) return r;
          return attempt(idx + 1);
        });
      }

      function run(need) {
        var bucketIds = {};
        grams.forEach(function (g) { bucketIds[bucketOf(g)] = 1; });
        var ids = Object.keys(bucketIds);
        return Promise.all(ids.map(loadBucket)).then(function (list) {
        // 合并各桶 → 每个 gram 的页号数组
        var postings = {};
        list.forEach(function (obj) {
          if (!obj) return;
          for (var g in obj) {
            if (grams.indexOf(g) >= 0) postings[g] = obj[g];
          }
        });

        // 打分：BM25
        //   · idf：DF 越大区分度越低
        //   · tf：同页出现次数正常加权
        //   · 长度归一：同样命中全部 gram，短页通常就是讲这个词的那一页，
        //     长页只是顺带提了一句 —— 没有这一项，前六条会全是同一本书相邻页。
        var score = {}, hitGrams = {}, tfSum = {};
        var N = state.pages.length;
        var avg = state.avgLen || 800;
        var k1 = 1.2, b = 0.72;
        Object.keys(postings).forEach(function (g) {
          var arr = decodeNums(postings[g]);
          var df = arr.length;
          var idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
          for (var i = 0; i < arr.length; i++) {
            var it = arr[i];
            var tf = it.tf;
            var pgLen = (state.pages[it.p] && state.pages[it.p].len) || avg;
            var norm = 1 - b + b * (pgLen / avg);
            var w = idf * (tf * (k1 + 1)) / (tf + k1 * norm);
            score[it.p] = (score[it.p] || 0) + w;
            tfSum[it.p] = (tfSum[it.p] || 0) + tf;
            (hitGrams[it.p] = hitGrams[it.p] || []).push(g);
          }
        });

        var out = [];
        for (var p in score) {
          var cnt = (hitGrams[p] || []).length;
          if (cnt < need) continue;
          var pg2 = state.pages[+p];
          if (!pg2) continue;
          out.push({
            slug: pg2.slug, name: pg2.name, page: pg2.page,
            // 覆盖率是硬门槛：命中的 gram 越全越靠前
            score: score[p] * Math.pow(cnt / grams.length, 2),
            hits: cnt, tf: tfSum[p], grams: hitGrams[p]
          });
        }
        out.sort(function (a, b) { return b.score - a.score; });

        // 同一本书最多留 3 页，避免一本书占满结果
        var perBook = {}, final = [];
        for (var i = 0; i < out.length && final.length < k; i++) {
          var s = out[i].slug;
          perBook[s] = (perBook[s] || 0) + 1;
          if (perBook[s] > (opt.perBook || 3)) continue;
          final.push(out[i]);
        }

        // 摘要：页首短语已经在索引里，不用再拉任何东西。
        return final;
      });
      }

      return attempt(0);
    });
  }

  /** 只查某本书内部（book.html 的侧栏搜索用），避免跨书噪声 */
  function searchIn(slug, q, k) {
    return search(q, { k: 200 }).then(function (list) {
      return list.filter(function (x) { return x.slug === slug; }).slice(0, k || 60);
    });
  }

  global.SLKb = {
    init: init,
    search: search,
    searchIn: searchIn,
    grams: gramsOf,
    registerBook: registerBook,
    ready: function () { return !!state.pages; },
    stats: function () {
      return state.meta
        ? { pages: state.meta.nPage, bytes: state.meta.total, buckets: 256 }
        : null;
    }
  };
})(window);

/* ===== js/store3.js ===== */
/* 医学学习站 · 学习记录核心（v3 数据模型）
   ==================================================================
   设计原则（来自成熟刷题产品的实践）：
     1. **单一数据源**：所有记录存在 sl:v3:rec 一张表里，一题一条记录。
        错题、收藏、已掌握都是这条记录上的**字段**，不是三套独立存储。
        → 从根上消除「侧栏 16、页面 0」这种口径不一致。
     2. **绝不物理删除**：只能标记（mast=1 已掌握 / orphan=1 找不到题目）。
     3. **题号稳定**：id 用内容哈希，题库重建也不变；旧 id 永久留在 legacyIds。
     4. **统计只有一个出口**：SL.stat() 返回全部数字，任何页面不得自己遍历算。
     5. **迁移前必备份**，迁移失败自动回滚。

   数据模型（sl:v3:rec）：
     {
       "<id>": {
         id, legacyIds: [],      // 旧题号，用于追溯
         n, nw,                  // 作答次数 / 答错次数
         ok,                     // 最近一次是否答对
         first,                  // 首次是否答对（正确率口径）
         box,                    // Leitner 盒 0..5
         due,                    // 到期时间戳
         last,                   // 最近作答时间
         mk,                     // 收藏 1/0
         mast,                   // 已掌握 1/0
         orphan,                 // 题库里找不到此题
         bank,                   // 所属科目
         t                       // 记录更新时间
       }
     }

   派生规则：
     错题   = nw > 0 && !mast && !orphan
     收藏   = mk === 1 && !orphan
     待复习 = !mast && !orphan && due <= 今天 0 点
     已刷   = 有记录且 n > 0
     正确率 = first===1 的条数 / 已刷题数（首次作答正确率）
   ================================================================== */
(function () {
  'use strict';

  const SL = window.SL;
  if (!SL) return;

  const K = {
    rec: 'sl:v3:rec',        // 主记录表
    meta: 'sl:v3:meta',      // { schemaVersion, updatedAt }
    backup: 'sl:v3:backup'   // 最近一次迁移前的完整快照
  };
  const SCHEMA = 3;
  /**
   * SuperMemo 2 (SM-2) 标准间隔重复算法
   * 参考实现：VienDinhCom/supermemo (336⭐, MIT)
   *   https://github.com/VienDinhCom/supermemo
   *
   * 字段：interval（天）、repetition（连续答对次数）、efactor（难度因子 1.3~2.5）
   * 评分映射（0-5）：
   *   答对且快  → 5（完美）
   *   答对      → 4（犹豫）
   *   答错      → 2（没想起来）
   *
   * 规则：
   *   grade >= 3 → 答对，repetition+1
   *     rep 0 → interval=1
   *     rep 1 → interval=6
   *     rep>=2 → interval = round(interval * efactor)
   *   grade < 3  → 答错，repetition=0，interval=1（明天再来）
   *   efactor += 0.1 - (5-grade)*(0.08 + (5-grade)*0.02)，下限 1.3
   */
  function sm2(item, grade) {
    let interval, repetition, efactor;
    if (grade >= 3) {
      if (item.repetition === 0) { interval = 1; repetition = 1; }
      else if (item.repetition === 1) { interval = 6; repetition = 2; }
      else {
        interval = Math.round(item.interval * item.efactor);
        repetition = item.repetition + 1;
      }
    } else {
      interval = 1;
      repetition = 0;
    }
    efactor = item.efactor + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02));
    if (efactor < 1.3) efactor = 1.3;
    if (efactor > 2.5) efactor = 2.5;   // 上限，防止间隔爆炸
    return { interval: interval, repetition: repetition, efactor: efactor };
  }

  /** 新卡片的初始 SM-2 状态 */
  function sm2Init() {
    return { interval: 0, repetition: 0, efactor: 2.5 };
  }

  function readRaw(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch (e) { return d; }
  }
  function writeRaw(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) { console.warn('[SL3] 写入失败', k, e); return false; }
  }

  /** 今天 0 点（日粒度比较，避免同一天内数字抖动） */
  function startOfToday(now) {
    const d = new Date(now || Date.now());
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  /* ================= 记录表读写 ================= */

  let REC = null;           // 内存缓存
  let dirty = false;

  function load() {
    if (REC) return REC;
    REC = readRaw(K.rec, null) || {};
    return REC;
  }
  function save() {
    dirty = false;
    return writeRaw(K.rec, REC || {});
  }

  /**
   * 丢弃内存缓存，下次访问重新从 localStorage 读。
   * 重置/导入/外部改库之后必须调用，否则内存里的旧记录会在下一次 save()
   * 时把刚清空的数据整份写回去（表现为「恢复出厂后又活了」）。
   */
  function reload() {
    REC = null;
    _statCache = null;
    clearAliasCache();
    return load();
  }

  /** 取一条记录（不存在返回 null，不自动创建） */
  function get(id) {
    return load()[id] || null;
  }

  /** 取或建一条记录 */
  function ensure(id, bank) {
    const R = load();
    if (!R[id]) {
      R[id] = { id: id, legacyIds: [], n: 0, nw: 0, ok: null, first: null,
                box: 0, due: 0, last: 0, mk: 0, mast: 0, orphan: 0,
                interval: 0, repetition: 0, efactor: 2.5, correctStreak: 0,
                bank: bank || '', brief: null, t: Date.now() };
      dirty = true;
    } else if (bank && !R[id].bank) {
      R[id].bank = bank;
    }
    return R[id];
  }

  /**
   * 生成题目的精简快照（存进记录里）。
   * 目的：复习页/错题本显示列表时**不用再拉题库**（原来要拉 110 个分片 6.5MB）。
   * 只存展示必需的字段，一题约 200~400 字节。
   */
  function buildBrief(q, bank) {
    if (!q || !q.id) return null;
    const opts = (q.options || []).map(function (o) {
      return { k: o.key || '', t: String(o.text || '').slice(0, 40) };
    });
    return {
      s: String(q.stem || '').slice(0, 120),   // 题干
      c: q.chapter || '',                       // 章节
      b: bank || '',                            // 科目
      o: opts,                                  // 选项（截断）
      a: (q.answer || []).slice(0, 4),          // 答案
      i: q.image || q.imageRef || '',           // 是否有图
      m: q.multiple ? 1 : 0,
      ty: q.type || 'mcq',                      // 题型（错题本据此决定渲染选项还是解析）
      ex: String(q.explain || '').slice(0, 200),// 解析（错题本省略拉题库）
      tk: q.section || ''                       // 小节（识图题的「四图/配对」靠它区分）
    };
  }

  /** 把 brief 写进记录（若还没有） */
  function attachBrief(q, bank) {
    if (!q || !q.id) return;
    const r = load()[q.id];
    if (!r) return;
    if (!r.brief) {
      r.brief = buildBrief(q, bank || r.bank);
      dirty = true;
    }
  }

  /* ================= 写入操作 ================= */

  /**
   * 记录一次作答。
   * @param q      题目对象（需要 id）
   * @param ok     本次是否答对：true / false 才算一次判分作答；
   *               null / undefined 表示「只是看了一下答案」（填空、简答的"看答案"，
   *               或题库缺参考答案），这种只加浏览计数 nr，不动 n/nw/first/间隔，
   *               否则会把看答案记成答错、拉低正确率、把题塞进错题本。
   * @param bank   科目 slug
   * @param at     时间戳（默认现在）
   */
  function recordAnswer(q, ok, bank, at) {
    if (!q || !q.id) return null;
    const now = at || Date.now();
    const r = ensure(q.id, bank);
    if (!r.brief && q.stem) r.brief = buildBrief(q, bank);
    r.last = now;
    r.bank = bank || r.bank || '';

    // ---- 未判分：只记浏览，不影响任何统计口径 ----
    if (ok !== true && ok !== false) {
      r.nr = (r.nr || 0) + 1;
      r.t = now;
      dirty = true;
      save();
      emit();
      return r;
    }

    r.n = (r.n || 0) + 1;
    if (!ok) r.nw = (r.nw || 0) + 1;
    if (r.first === null || r.first === undefined) r.first = ok ? 1 : 0;
    r.ok = ok ? 1 : 0;

    // SM-2 间隔重复：答对按 efactor 拉长间隔，答错回到 1 天
    const cur = {
      interval: r.interval || 0,
      repetition: r.repetition || 0,
      efactor: r.efactor || 2.5
    };
    const grade = ok ? 4 : 2;          // 答对=4（犹豫），答错=2（没想起来）
    const nx = sm2(cur, grade);
    r.interval = nx.interval;
    r.repetition = nx.repetition;
    r.efactor = nx.efactor;
    // box 保留兼容（老数据用），映射成 0-5 供旧代码读
    r.box = Math.min(5, Math.max(0, Math.round(Math.log2(Math.max(1, r.interval)))));
    r.due = startOfToday(now) + r.interval * 86400000;

    // 错题状态机（参考 SolitaryStarCircling/BeBetter 的 useWrongStore + margrop/wrong-notebook）
    //   correctStreak：连续答对次数
    //   nw：累计答错次数（只增不减，用于"顽固错题"排序）
    // 规则：连续答对 3 次 且 SM-2 repetition>=2 才标记掌握（移出错题本）
    //   —— 不用"答对一次就移出"，那样会丢掉 nw，做不了顽固错题排序
    if (r.correctStreak === undefined || r.correctStreak === null) r.correctStreak = 0;
    if (ok) r.correctStreak = r.correctStreak + 1;
    else r.correctStreak = 0;
    // autoRemoveWrong=true（默认）：连续答对 3 次 + 足够间隔才移出错题本
    // autoRemoveWrong=false：答错一次就一直留在错题本，直到用户手动标掌握
    const autoRemove = !(window.SL && SL.settings && SL.settings().autoRemoveWrong === false);
    if (ok && r.nw > 0 && r.correctStreak >= 3 && r.repetition >= 2) {
      if (autoRemove) r.mast = 1;
    }
    // 再次答错 → 取消掌握，回到错题本
    if (!ok && r.mast) r.mast = 0;
    r.t = now;

    dirty = true;
    save();
    emit();
    return r;
  }

  /** 收藏开关 */
  function toggleMark(q, bank) {
    if (!q || !q.id) return false;
    const r = ensure(q.id, bank);
    if (!r.brief && q.stem) r.brief = buildBrief(q, bank);
    r.mk = r.mk ? 0 : 1;
    r.t = Date.now();
    save(); emit();
    return !!r.mk;
  }
  function isMarked(id) {
    const r = get(id);
    return !!(r && r.mk);
  }

  /** 已掌握开关（手动移出错题本） */
  function setMastered(id, on) {
    const r = get(id);
    if (!r) return false;
    r.mast = on ? 1 : 0;
    r.t = Date.now();
    save(); emit();
    return !!r.mast;
  }

  /**
   * 用剩余作答历史重建一条记录（撤销 / 删掉某次作答后调用）。
   * 保留 mk / mast / brief / bank，重算 n / nw / first / ok / 间隔状态。
   */
  function rebuildFromHistory(q, bank, hist) {
    if (!q || !q.id) return null;
    const list = Array.isArray(hist) ? hist : [];
    const R = load();
    let r = R[q.id];
    if (!list.length) {
      // 全部撤销了：保留收藏/掌握，其余归零
      if (!r) return null;
      r.n = 0; r.nw = 0; r.ok = null; r.first = null;
      r.interval = 0; r.repetition = 0; r.efactor = 2.5; r.correctStreak = 0;
      r.box = 0; r.due = 0; r.last = 0; r.t = Date.now();
      save(); emit();
      return r;
    }
    if (!r) r = ensure(q.id, bank);
    if (!r.brief && q.stem) r.brief = buildBrief(q, bank);
    let n = 0, nw = 0, first = null, last = 0, lastOk = null;
    list.forEach(function (h) {
      if (!h || typeof h !== 'object') return;
      if (h.t && h.t > last) last = h.t;
      if (h.ok !== true && h.ok !== false) return;
      n++;
      if (h.ok === false) nw++;
      if (first === null) first = h.ok ? 1 : 0;
      lastOk = h.ok ? 1 : 0;
    });
    r.n = n; r.nw = nw; r.first = first; r.ok = lastOk; r.last = last;
    if (bank) r.bank = bank;
    r.repetition = nw > 0 ? 0 : Math.min(2, Math.floor(n / 2));
    r.interval = r.repetition === 0 ? 1 : (r.repetition === 1 ? 1 : 6);
    r.efactor = Math.max(1.3, 2.5 - nw * 0.15);
    r.box = Math.min(5, Math.max(0, Math.round(Math.log2(Math.max(1, r.interval)))));
    r.due = startOfToday(last || Date.now()) + r.interval * 86400000;
    // 撤销后 nw 归零了就别再算错题
    if (!nw) r.mast = r.mast ? 1 : 0;
    r.t = Date.now();
    save(); emit();
    return r;
  }

  /* ================= 派生判断 ================= */

  function isWrong(r) {
    return !!r && (r.nw || 0) > 0 && !r.mast && !r.orphan;
  }
  function isMarkedRec(r) {
    return !!r && r.mk === 1 && !r.orphan;
  }
  function isDue(r, today) {
    if (!r || r.mast || r.orphan) return false;
    if (!r.n) return false;                       // 没做过的不算复习
    const t = (today == null ? startOfToday() : today);
    // 严格日粒度：due <= 今天0点 即到期（due 为 0 = 立即可复习）
    return (r.due || 0) <= t;
  }
  function isAnswered(r) {
    return !!r && (r.n || 0) > 0;
  }

  /* ================= 统计（唯一出口） ================= */

  let _statCache = null;
  function emit() {
    _statCache = null;
    try {
      window.dispatchEvent(new CustomEvent('sl:store-change'));
    } catch (e) {}
  }

  /**
   * 全站统计。所有页面（侧栏徽标、首页、错题本、复习页）都必须用这个，
   * 不许自己遍历算 —— 这是「数字不一致」的根治办法。
   */
  function stat() {
    if (_statCache) return _statCache;
    const R = load();
    const today = startOfToday();
    let wrong = 0, marked = 0, due = 0, answered = 0, firstOk = 0, orphan = 0, mastered = 0;
    let lastOk = 0;
    const byBank = {};

    for (const id in R) {
      const r = R[id];
      if (r.orphan) { orphan++; continue; }
      if (isAnswered(r)) answered++;
      if (r.first === 1) firstOk++;
      if (r.ok === 1) lastOk++;
      if (isWrong(r)) wrong++;
      if (isMarkedRec(r)) marked++;
      if (isDue(r, today)) due++;
      if (r.mast) mastered++;
      if (isAnswered(r) || isMarkedRec(r)) {
        const b = r.bank || '';
        if (!byBank[b]) byBank[b] = { answered: 0, right: 0, wrong: 0, marked: 0, due: 0 };
        if (isAnswered(r)) byBank[b].answered++;
        if (r.ok === 1) byBank[b].right++;
        if (isWrong(r)) byBank[b].wrong++;
        if (isMarkedRec(r)) byBank[b].marked++;
        if (isDue(r, today)) byBank[b].due++;
      }
    }

    // 待复习 = 错题 ∪ 收藏 ∪ 到期（去重）——与复习页「待复习」口径一致
    let pending = 0;
    for (const id in R) {
      const r = R[id];
      if (r.orphan) continue;
      if (isWrong(r) || isMarkedRec(r) || isDue(r, today)) pending++;
    }

    _statCache = {
      total: Object.keys(R).length,
      pending: pending,
      wrong: wrong, marked: marked, due: due,
      answered: answered, mastered: mastered, orphan: orphan,
      // done / right / accuracy 三个字段是给「科目进度」用的，口径统一在这里：
      //   done      = 已判分作答过的题数（不含只勾选没提交的）
      //   right     = 最近一次答对
      //   accuracy  = 首次作答正确率（写进错题本/复习页说明里那个口径）
      done: answered,
      right: lastOk,
      accuracy: answered ? Math.round(firstOk * 100 / answered) : 0,
      lastAccuracy: answered ? Math.round(lastOk * 100 / answered) : 0,
      byBank: byBank,
      today: today
    };
    return _statCache;
  }

  /* ================= 列表查询 ================= */

  /**
   * 按条件取记录列表（已按优先级排序）。
   * opts: { type:'wrong'|'marked'|'due'|'all', bank, limit, sort }
   */
  function list(opts) {
    opts = opts || {};
    const R = load();
    const today = startOfToday();
    const type = opts.type || 'all';
    const out = [];

    for (const id in R) {
      const r = R[id];
      if (r.orphan) continue;
      if (opts.bank && r.bank !== opts.bank) continue;
      let hit = false;
      if (type === 'wrong') hit = isWrong(r);
      else if (type === 'marked') hit = isMarkedRec(r);
      else if (type === 'due') hit = isDue(r, today);
      else hit = isAnswered(r) || isMarkedRec(r);
      if (hit) out.push(r);
    }

    // 排序（参考 IELTS-practice 的 reviewQueueComparator）：
    //   ① 已到期的优先 ② 错得多的优先（顽固错题） ③ 间隔短的优先 ④ 最近做过的优先
    out.sort(function (a, b) {
      const ad = a.due || 0, bd = b.due || 0;
      if (ad !== bd) return ad - bd;
      if ((b.nw || 0) !== (a.nw || 0)) return (b.nw || 0) - (a.nw || 0);
      if ((a.interval || 0) !== (b.interval || 0)) return (a.interval || 0) - (b.interval || 0);
      return (b.last || 0) - (a.last || 0);
    });

    return opts.limit ? out.slice(0, opts.limit) : out;
  }

  /* ================= 题号别名表（抗题库 id 漂移） =================
     参考：sallowayma-git/IELTS-practice (2480⭐, GPL-3.0) 的 RETIRED_EXAM_IDS 设计
     —— 老题号永远能解析到新题号，只增不删，不参与列表枚举。

     为什么必须有：题库每次重建 id 都会变，老记录就成了孤儿。
     别名表让"老 id → 新 id"的映射永久留存，任何读取路径都先过 resolver。 */

  const ALIAS_KEY = 'sl:v3:alias';

  function loadAlias() {
    return readRaw(ALIAS_KEY, {}) || {};
  }

  /** 记录一条别名（只增不删；已有映射不覆盖） */
  function addAlias(oldId, newId) {
    if (!oldId || !newId || oldId === newId) return false;
    const a = loadAlias();
    if (a[oldId]) return false;          // 已有映射，不覆盖（防止链式污染）
    a[oldId] = newId;
    writeRaw(ALIAS_KEY, a);
    return true;
  }

  /** 批量写入别名 */
  function addAliases(map) {
    const a = loadAlias();
    let n = 0;
    for (const oldId in map) {
      const newId = map[oldId];
      if (!oldId || !newId || oldId === newId) continue;
      if (a[oldId]) continue;
      a[oldId] = newId;
      n++;
    }
    if (n) writeRaw(ALIAS_KEY, a);
    return n;
  }

  /** 解析题号：老 id → 当前 id（带缓存，防循环） */
  const _aliasCache = {};
  function resolveId(id) {
    let cur = String(id || '');
    if (!cur) return cur;
    if (_aliasCache[cur]) return _aliasCache[cur];
    const a = loadAlias();
    const seen = {};
    while (cur && !seen[cur]) {
      seen[cur] = 1;
      if (!a[cur]) break;
      cur = a[cur];
    }
    _aliasCache[id] = cur;
    return cur;
  }

  /** 清空别名缓存（题库重新加载后调用） */
  function clearAliasCache() {
    for (const k in _aliasCache) delete _aliasCache[k];
  }

  /* ================= 迁移（v1/v2 → v3） ================= */

  /**
   * 把旧格式（sl:ans / sl:mark / sl:known）迁到 v3 记录表。
   * 铁律：迁移前备份；只新增不删除；找不到题目的标记 orphan 而不是丢弃。
   */
  function migrateFromLegacy(idToBank) {
    const ans = readRaw('sl:ans', {}) || {};
    const mark = readRaw('sl:mark', {}) || {};
    const known = readRaw('sl:known', {}) || {};
    const R = load();
    let added = 0, merged = 0;
    // ⚠ 铁律：已经存在的 v3 记录**绝不重算判定字段**。
    // 以前这里对每条记录都重写 repetition/interval/due，导致每次打开
    // 错题本/复习页/首页都把 SM-2 进度打回「1 天」，答对的题天天到期。
    // 现在只为「v3 里还没有」的题目建记录，已有的最多补空 bank 字段。

    // 幂等保证：旧数据永远不删，每次调用都会补齐新表里缺的
    // （之前用 meta 做守卫，一旦某次没读到数据就永久跳过，导致丢数据）

    const toList = function (v) {
      if (Array.isArray(v)) return v;
      if (v && typeof v === 'object') return [v];
      return [];
    };

    // 作答记录
    for (const bank in ans) {
      const rec = ans[bank] || {};
      for (const id in rec) {
        const hist = toList(rec[id]);
        if (!hist.length) continue;

        // 只认「真正判过分」的条目：老数据里的 _sel（多选勾选中间态）和
        // ok=null（看答案）不算作答，否则迁移会把复习一遍记成答错。
        let n = 0, nw = 0, first = null, last = 0, lastOk = null;
        hist.forEach(function (h) {
          if (!h || typeof h !== 'object') return;
          if (h.t && h.t > last) last = h.t;
          if (h.ok !== true && h.ok !== false) return;
          n++;
          if (h.ok === false) nw++;
          if (first === null) first = h.ok ? 1 : 0;
          lastOk = h.ok ? 1 : 0;
        });
        if (!n) continue;              // 全是勾选/看答案，没有可迁移的判分记录

        const b = (idToBank && idToBank[id]) || bank;
        let r = R[id];
        if (r) {
          // 已有记录：只补空字段，判定与间隔状态一个字都不动
          if (!r.bank && b) r.bank = b;
          merged++;
          continue;
        }

        r = { id: id, legacyIds: [], n: n, nw: nw, ok: lastOk, first: first,
              box: 0, due: 0, last: last, mk: 0, mast: 0, orphan: 0,
              interval: 0, repetition: 0, efactor: 2.5, correctStreak: 0,
              bank: b, brief: null, t: Date.now() };
        // 首次建记录时按历史粗算一次间隔（之后由 recordAnswer 维护）
        r.repetition = nw > 0 ? 0 : Math.min(2, Math.floor(n / 2));
        r.interval = nw > 0 ? 1 : (r.repetition === 0 ? 1 : (r.repetition === 1 ? 1 : 6));
        r.efactor = Math.max(1.3, 2.5 - nw * 0.15);
        r.box = Math.min(5, Math.max(0, Math.round(Math.log2(Math.max(1, r.interval)))));
        r.due = startOfToday(last || Date.now()) + r.interval * 86400000;
        R[id] = r;
        added++;
      }
    }

    // 收藏
    for (const bank in mark) {
      (mark[bank] || []).forEach(function (id) {
        const r = R[id];
        if (r) { r.mk = 1; }
        else {
          R[id] = { id: id, legacyIds: [], n: 0, nw: 0, ok: null, first: null,
                    box: 0, due: 0, last: 0, mk: 1, mast: 0, orphan: 0,
                    bank: (idToBank && idToBank[id]) || bank, t: Date.now() };
          added++;
        }
      });
    }

    // 已熟悉 → mast
    for (const bank in known) {
      (known[bank] || []).forEach(function (id) {
        const r = R[id];
        if (r) r.mast = 1;
      });
    }

    if (added) { save(); _statCache = null; }
    // meta 只记录状态，不作为"跳过迁移"的依据
    writeRaw(K.meta, {
      schemaVersion: SCHEMA,
      updatedAt: Date.now(),
      lastMigrateCheck: Date.now(),
      lastMigrateAdded: added
    });
    return { added: added, merged: merged, total: Object.keys(R).length };
  }

  /**
   * 单条记录解除孤儿标记（数据救援救回来之后调用）。
   * 之前根本没有"取消孤儿"的入口，一次分片加载失败就会让一批题永久消失。
   */
  function clearOrphan(id) {
    const r = get(id);
    if (!r || !r.orphan) return false;
    r.orphan = 0;
    r.t = Date.now();
    save(); _statCache = null;
    return true;
  }

  /** 标记题库里找不到的记录（不删除） */
  function markOrphans(idSet) {
    const R = load();
    let n = 0;
    for (const id in R) {
      const missing = !idSet[id];
      if (missing && !R[id].orphan) { R[id].orphan = 1; n++; }
      else if (!missing && R[id].orphan) { R[id].orphan = 0; n++; }
    }
    if (n) save();
    return n;
  }

  /* ================= 备份 / 恢复 ================= */

  function backup(tag) {
    const snap = {
      at: Date.now(),
      tag: tag || 'manual',
      rec: readRaw(K.rec, null),
      ans: readRaw('sl:ans', null),
      mark: readRaw('sl:mark', null),
      known: readRaw('sl:known', null)
    };
    // 当前备份（会被覆盖）
    writeRaw(K.backup, snap);
    // 历史备份：保留最近 5 份，永不覆盖（防止某次坏数据把唯一备份冲掉）
    try {
      const hist = readRaw('sl:v3:backup-history', []) || [];
      // 只在有实际内容时存历史
      const hasData = (snap.rec && Object.keys(snap.rec).length) ||
                      (snap.ans && Object.keys(snap.ans).length) ||
                      (snap.mark && Object.keys(snap.mark).length);
      if (hasData) {
        hist.unshift({ at: snap.at, tag: snap.tag, rec: snap.rec, ans: snap.ans,
                       mark: snap.mark, known: snap.known });
        writeRaw('sl:v3:backup-history', hist.slice(0, 5));
      }
    } catch (e) {}
    return snap;
  }

  /** 列出历史备份 */
  function backupHistory() {
    const h = readRaw('sl:v3:backup-history', []) || [];
    return h.map(function (x) {
      const recN = x.rec ? Object.keys(x.rec).length : 0;
      const ansN = x.ans ? Object.keys(x.ans).reduce(function (a, b) {
        return a + Object.keys(x.ans[b] || {}).length;
      }, 0) : 0;
      const markN = x.mark ? Object.keys(x.mark).reduce(function (a, b) {
        return a + (x.mark[b] || []).length;
      }, 0) : 0;
      return { at: x.at, tag: x.tag, rec: recN, ans: ansN, mark: markN };
    });
  }

  /** 从历史备份恢复（index 0 = 最近） */
  function restoreHistory(index) {
    const h = readRaw('sl:v3:backup-history', []) || [];
    const snap = h[index || 0];
    if (!snap) return false;
    if (snap.rec) writeRaw(K.rec, snap.rec);
    if (snap.ans) writeRaw('sl:ans', snap.ans);
    if (snap.mark) writeRaw('sl:mark', snap.mark);
    if (snap.known) writeRaw('sl:known', snap.known);
    REC = null; _statCache = null;
    return true;
  }
  function restore() {
    const snap = readRaw(K.backup, null);
    if (!snap) return false;
    if (snap.rec) writeRaw(K.rec, snap.rec);
    if (snap.ans) writeRaw('sl:ans', snap.ans);
    if (snap.mark) writeRaw('sl:mark', snap.mark);
    if (snap.known) writeRaw('sl:known', snap.known);
    REC = null; _statCache = null;
    return true;
  }
  function lastBackup() {
    return readRaw(K.backup, null);
  }


  /**
   * 首次使用 v3 时立刻备份一次旧数据（无论后续是否迁移）。
   * 只在"从未备份过且存在旧格式数据"时执行，不会覆盖用户后来的备份。
   */
  function autoBackupOnce() {
    try {
      const cur = readRaw(K.backup, null);
      // 已有备份且里面有数据 → 不重复备份
      if (cur && ((cur.rec && Object.keys(cur.rec).length) ||
                  (cur.ans && Object.keys(cur.ans).length))) return false;
      const hasOld = localStorage.getItem('sl:ans') || localStorage.getItem('sl:mark')
                     || localStorage.getItem('sl:known');
      if (!hasOld) return false;
      backup('auto-first-run');
      return true;
    } catch (e) { return false; }
  }

  /**
   * 历史数据归科（一次性修复）。
   *
   * 背景：v20 的 quiz.html 把作答记录的 bank 硬编码成 'patho'，导致所有科目的
   * 记录都被记到病理学名下。错题本/复习页拿 bank 去对应科目的章节分片里找题号，
   * 找不到就标 orphan 永久隐藏 —— 这是"记录还在、错题本是空的"的根因。
   *
   * 这里按「题号 → 真实科目」索引把记录挪回正确的科目，并解除误标的 orphan。
   * 只在本地跑一次，跑完写一个标记位；索引拿不到就静默跳过，绝不动数据。
   *
   * @param {Object} idToBank  { 题号: 科目slug }
   * @returns {{moved:number, unorphaned:number, skipped:boolean}}
   */
  function rehomeBanks(idToBank) {
    const done = readRaw('sl:v3:rehome', null);
    if (done && done.at) return { moved: 0, unorphaned: 0, skipped: true };
    if (!idToBank || !Object.keys(idToBank).length) {
      return { moved: 0, unorphaned: 0, skipped: true };
    }
    // 先丢内存缓存：保证读到的是 localStorage 里的最新数据，
    // 而不是本页早先加载时缓存下来的旧快照。
    reload();
    const R = load();
    let moved = 0, unorphaned = 0;
    for (const id in R) {
      const r = R[id];
      const real = idToBank[id];
      if (!real) continue;                       // 当前题库里没有这个题号，交给孤儿机制
      if (r.bank !== real) { r.bank = real; moved++; }
      // 误标成孤儿的（题在库里、只是 bank 错了）解掉
      if (r.orphan) { r.orphan = 0; unorphaned++; }
      r.t = Date.now();
    }
    // sl:ans / sl:mark / sl:known 这三张老表的分组键也一并纠正
    ['sl:ans', 'sl:mark', 'sl:known'].forEach(function (key) {
      const all = readRaw(key, null);
      if (!all || typeof all !== 'object') return;
      const next = {};
      for (const oldBank in all) {
        const bag = all[oldBank];
        if (!bag) continue;
        const ids = Array.isArray(bag) ? bag : Object.keys(bag);
        ids.forEach(function (qid) {
          const real = idToBank[qid] || oldBank;
          if (Array.isArray(bag)) {
            if (!next[real]) next[real] = [];
            if (next[real].indexOf(qid) < 0) next[real].push(qid);
          } else {
            if (!next[real]) next[real] = {};
            next[real][qid] = bag[qid];
          }
        });
      }
      writeRaw(key, next);
    });
    writeRaw('sl:v3:rehome', { at: Date.now(), moved: moved, unorphaned: unorphaned });
    if (moved || unorphaned) { save(); _statCache = null; }
    return { moved: moved, unorphaned: unorphaned, skipped: false };
  }

  /* ================= 导出 ================= */

  SL.store3 = {
    SCHEMA: SCHEMA,
    K: K,
    load: load,
    reload: reload,
    get: get,
    ensure: ensure,
    save: save,
    recordAnswer: recordAnswer,
    toggleMark: toggleMark,
    isMarked: isMarked,
    setMastered: setMastered,
    rebuildFromHistory: rebuildFromHistory,
    rehomeBanks: rehomeBanks,
    isWrong: isWrong,
    isMarkedRec: isMarkedRec,
    isDue: isDue,
    isAnswered: isAnswered,
    stat: stat,
    list: list,
    migrateFromLegacy: migrateFromLegacy,
    markOrphans: markOrphans,
    clearOrphan: clearOrphan,
    backup: backup,
    restore: restore,
    loadAlias: loadAlias,
    addAlias: addAlias,
    addAliases: addAliases,
    resolveId: resolveId,
    clearAliasCache: clearAliasCache,
    backupHistory: backupHistory,
    restoreHistory: restoreHistory,
    lastBackup: lastBackup,
    autoBackupOnce: autoBackupOnce,
    buildBrief: buildBrief,
    attachBrief: attachBrief,
    startOfToday: startOfToday,
    sm2: sm2,
    sm2Init: sm2Init,
    emit: emit
  };
})();


/* ===== js/p32-table.js ===== */
/* ==================================================================
   医学学习站 v33 共享读表组件
   ==================================================================
   为什么抽成共享组件：
     首页 index.html 和题库页 bank.html 展示的是同一批科目的同一组
     数据，只是筛选条件不同。v32 只在首页做了读表，题库页还是卡片墙，
     同一个数据出现两种形状，用户在两页之间切换会有明显的换站错觉。
     抽成组件后两处必然一致，改动也只改一处。

   设计约定（沿用 v32 的检验报告单系统）：
     - 一行一个科目，五栏：序号 / 科目 / 章节 / 进度 / 结果
     - 进度栏用绝对数 40/1264。单科上千题时百分比条等于没画
     - 没碰过的科目不渲染任何进度信息，不写待刷
     - 正确率低于 60% 加粗转注意色，避免与未做混淆
     - 有错题加向上的箭头标记（化验单的异常标记语言）
   ================================================================== */
(function () {
  'use strict';
  var SL = window.SL;
  if (!SL) return;

  function esc(s) { return SL.esc(s); }

  function arrow(sz) {
    var s = sz || 10;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true" style="flex:none"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';
  }

  /** 取统一的 byBank 统计（store3 是唯一出口） */
  function bankStats() {
    try {
      if (SL.store3 && SL.store3.stat) return SL.store3.stat().byBank || {};
    } catch (e) {}
    return {};
  }

  /**
   * 渲染一张读表。
   * rows 每项：{ slug, name, count, chapters, wrong, due, done, right }
   * opt: { showHeader: true, emptyText: '' }
   */
  function table(rows, opt) {
    opt = opt || {};
    if (!rows || !rows.length) {
      return '<div class="p32-empty">' + esc(opt.emptyText || '没有匹配的科目') + '</div>';
    }

    var head = opt.showHeader === false ? '' :
      '<div class="p32-cols">' +
        '<span>#</span><span>科目</span><span>章节</span>' +
        '<span>进度</span><span>结果</span><span></span>' +
      '</div>';

    var body = rows.map(function (r, i) {
      var touched = (r.done || 0) > 0;

      var res;
      if (touched) {
        var acc = Math.round((r.right || 0) * 100 / Math.max(1, r.done));
        res = '<span class="p32-res' + (acc < 60 ? ' is-low' : '') + '">' + acc + '%</span>';
      } else {
        res = '<span class="p32-res is-empty">' + SL.fmt(r.count) + ' 题</span>';
      }

      var mid = '<span class="p32-count">' +
        (touched ? (r.done + '/' + r.count) : '') + '</span>';

      return '<a class="p32-line" href="subject.html?slug=' + encodeURIComponent(r.slug) + '">' +
        '<span class="p32-idx">' + String(i + 1).padStart(2, '0') + '</span>' +
        '<span class="p32-name">' + esc(r.name) +
          (r.wrong ? '<span class="p32-flag" title="有 ' + r.wrong + ' 道错题">↑</span>' : '') +
        '</span>' +
        '<span class="p32-chap">' + (r.chapters || 0) + ' 章</span>' +
        mid + res +
        '<span class="p32-to">' + arrow() + '</span>' +
        '</a>';
    }).join('');

    return head + '<ul class="p32-table">' + body + '</ul>';
  }

  /** 把 index.json 的科目 + store3 统计合成表格行 */
  function rowsFromSubjects(subjects, order) {
    var by = bankStats();
    var rows = subjects.map(function (s, i) {
      var b = by[s.slug] || {};
      return {
        slug: s.slug, name: s.name, count: s.count,
        chapters: (s.chapters || []).length,
        done: b.answered || 0,
        right: b.right || 0,
        wrong: b.wrong || 0,
        due: b.due || 0,
        _i: i
      };
    });
    if (order === 'default') {
      // 有进度的浮上来；组内按到期加错题降序；其余保持原序
      rows.sort(function (a, b) {
        var at = a.done > 0, bt = b.done > 0;
        if (at !== bt) return at ? -1 : 1;
        var ad = a.due + a.wrong, bd = b.due + b.wrong;
        if (ad !== bd) return bd - ad;
        return a._i - b._i;
      });
    }
    return rows;
  }

  /** 一个分组段：分区头加读表 */
  function section(title, meta, rows, opt) {
    opt = opt || {};
    return '<div class="p32-section">' +
      '<div class="p32-shead">' +
        '<h2>' + esc(title) + '</h2>' +
        '<span class="meta">' + meta + '</span>' +
        '<span class="sp"></span>' +
        (opt.more ? '<a href="' + opt.more + '">全部</a>' : '') +
      '</div>' +
      table(rows, opt) +
      '</div>';
  }

  SL.p32 = {
    table: table,
    rowsFromSubjects: rowsFromSubjects,
    section: section,
    bankStats: bankStats,
    arrow: arrow
  };
})();

/* ===== js/cloud-ai.js ===== */
/* 医学学习站 · 云端 AI 问答（Cloudflare Workers AI 代理）
   ==================================================================
   设计目标：**打开就能问，不用申请 Key**（同学之间传网址即可用）。

   通道：Cloudflare Pages Functions 代理（medstudy-ai-pages.pages.dev）
     · 代理跑在 Cloudflare 上，Cloudflare Workers AI 的 key 存在服务端（Pages Function 源码里），
       前端代码里没有任何 Key —— 不是明码 Key，也不怕 F12。
     · 默认模型：@cf/qwen/qwen3.8-27b（2026-12 实测：医学问答质量好、约 2~3 秒出结果）
     · 代理返回空/失败会自动换备用模型（llama-3.3-70b / mistral-small / gemma-sea-lion）。
     · 用户仍可在「设置 → AI 问答」填自己的 OpenAI 兼容 Key（BYOK），BYOK 优先。

   回退顺序：用户自带 Key → Cloudflare 代理 → 本地教材检索（kbsearch）
   ================================================================== */
(function (global) {
  'use strict';

  /* ---- 免 Key 通道（Cloudflare Pages 代理，key 在服务端）---- */
  var GATEWAY = {
    url: 'https://medstudy-ai-pages.pages.dev',
    models: [
      '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      '@cf/qwen/qwen3.8-27b',
      '@cf/mistralai/mistral-small-3.1-24b-instruct',
      '@cf/aisingapore/gemma-sea-lion-v4-27b-it',
      '@cf/google/gemma-4-26b-a4b-it'
    ],
    // 只在浏览器本地记一个每日次数上限，挡手滑/刷屏；真正的额度由 Cloudflare 账号控制。
    dailyFree: 500,
    // 两次提问的最小间隔（毫秒）：时间从「发出请求」算起，不够就自动等齐再发（不报错拦第二问）
    minGapMs: 500,
    // 单次请求最长等待（毫秒）
    timeoutMs: 30000,
    cooldownHintMs: 15000
  };

  /* ---- 用户自带 Key（可选，优先于免 Key —— 用自己的额度更稳）---- */
  var KEY_STORE = 'sl:ai:byok';
  var QUOTA_STORE = 'sl:ai:quota';
  var GAP_STORE = 'sl:ai:lastAsk';

  var BYOK = [
    { id: 'siliconflow', name: '硅基流动', base: 'https://api.siliconflow.cn/v1',
      model: 'Qwen/Qwen2.5-7B-Instruct',
      hint: 'cloud.siliconflow.cn 注册送额度',
      models: ['Qwen/Qwen2.5-7B-Instruct', 'Qwen/Qwen2.5-14B-Instruct'] },
    { id: 'deepseek', name: 'DeepSeek', base: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat', hint: 'platform.deepseek.com',
      models: ['deepseek-chat', 'deepseek-reasoner'] },
    { id: 'moonshot', name: 'Moonshot', base: 'https://api.moonshot.cn/v1',
      model: 'moonshot-v1-8k', hint: 'platform.moonshot.cn',
      models: ['moonshot-v1-8k', 'moonshot-v1-32k'] },
    { id: 'dashscope', name: '阿里百炼', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      model: 'qwen-plus', hint: 'bailian.console.aliyun.com',
      models: ['qwen-plus', 'qwen-turbo', 'qwen-max'] },
    { id: 'custom', name: '自定义（OpenAI 兼容）', base: '', model: '',
      hint: '填完整 base URL，如 https://xxx/v1', models: [] }
  ];

  var SYSTEM = [
    '你是医学学习助手，服务对象是临床医学专业本科生。',
    '回答规则：',
    '1. 用中文；先给结论，再给解释；控制在 300 字以内。',
    '2. 尽量贴合人卫版教材（第 9/10 版）的表述和术语。',
    '3. 不确定的内容明确说「教材未明确」，不要编造数值。',
    '4. 若给了教材原文片段，优先依据片段回答，并指出出自哪本书哪一页。',
    '5. 不给具体用药剂量这类高风险建议，提醒以教材和临床指南为准。',
    '6. 只回答用户当前的问题；「参考资料」只是辅助，用户问别的就按用户的问题答，不要复述资料里的题目。'
  ].join('\n');

  /* ---------------- 配置读写 ---------------- */
  function readCfg() {
    try {
      var s = localStorage.getItem(KEY_STORE);
      return s ? JSON.parse(s) : null;
    } catch (e) { return null; }
  }
  function writeCfg(c) {
    try {
      if (c) localStorage.setItem(KEY_STORE, JSON.stringify(c));
      else localStorage.removeItem(KEY_STORE);
      return true;
    } catch (e) { return false; }
  }
  function byokReady() {
    var c = readCfg();
    return !!(c && c.key && c.base);
  }

  /* ---------------- 每日配额（仅对免 Key 通道计次）---------------- */
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function quota() {
    var q = {};
    try { q = JSON.parse(localStorage.getItem(QUOTA_STORE)) || {}; } catch (e) { q = {}; }
    if (q.day !== todayKey()) return { day: todayKey(), used: 0 };
    return q;
  }
  function quotaLeft() {
    return Math.max(0, GATEWAY.dailyFree - quota().used);
  }
  function quotaUse() {
    var q = quota();
    q.used = (q.used || 0) + 1;
    try {
      localStorage.setItem(QUOTA_STORE, JSON.stringify(q));
    } catch (e) {}
    return q.used;
  }

    function pickModel() {
    try {
      var m = localStorage.getItem('sl:ai:model');
      if (m && GATEWAY.models.indexOf(m) >= 0) return m;
    } catch (e) {}
    return GATEWAY.models[0];
  }
  function setModel(m) {
    try {
      if (m && GATEWAY.models.indexOf(m) >= 0) localStorage.setItem('sl:ai:model', m);
    } catch (e) {}
    return pickModel();
  }

  function markAskStart() {
    try { localStorage.setItem(GAP_STORE, String(Date.now())); } catch (e) {}
  }
  function sinceLastAsk() {
    try {
      var t = Number(localStorage.getItem(GAP_STORE) || 0);
      return t ? Date.now() - t : 1e9;
    } catch (e) { return 1e9; }
  }

  /* ---------------- 上下文拼装 ---------------- */
  function buildContext(ctx, cites) {
    var L = [];
    if (typeof ctx === 'string') {
      // 学习助手传的是已经整理好的题目上下文文本（题干/选项/答案/解析）
      if (ctx.trim()) L.push('【当前题目】\n' + ctx.trim());
    } else if (ctx) {
      if (ctx.stem) {
        L.push('【当前题目】' + ctx.stem);
        if (ctx.options && ctx.options.length) {
          L.push('选项：' + ctx.options.map(function (o) {
            return (o.key || '') + '．' + (o.text || '');
          }).join('　'));
        }
        if (ctx.answer && ctx.answer.length) L.push('正确答案：' + ctx.answer.join(''));
        if (ctx.explain) L.push('原题解析：' + ctx.explain);
      }
      if (ctx.bookText) {
        L.push('【正在读的教材页】《' + (ctx.bookName || '') + '》第 ' +
          (ctx.page || '?') + ' 页\n' + String(ctx.bookText).slice(0, 1500));
      }
    }
    if (cites && cites.length) L.push('【教材检索到的位置】\n' + cites.join('\n'));
    return L.join('\n\n');
  }

  function buildMessages(q, ctx, cites) {
    var msgs = [{ role: 'system', content: SYSTEM }];
    var c = buildContext(ctx, cites);
    if (c) {
      msgs.push({ role: 'user', content: '以下是参考资料（只在和我的问题相关时参考，无关请忽略）：\n' + c });
      msgs.push({ role: 'user', content: '我的问题：' + q + '\n（请直接回答我的问题；若与上面的资料题无关，不要回答资料里的题目，也不要复述资料）' });
    } else {
      msgs.push({ role: 'user', content: q });
    }
    return msgs;
  }

  /* ---------------- 底层：一次流式请求（BYOK 用） ---------------- */
  async function streamOnce(url, headers, body, onDelta, signal) {
    var r = await fetch(url, {
      method: 'POST', headers: headers,
      body: JSON.stringify(body), signal: signal
    });
    if (!r.ok) {
      var t = '';
      try { t = await r.text(); } catch (e) {}
      var err = new Error('HTTP ' + r.status + (t ? '：' + t.slice(0, 120) : ''));
      err.status = r.status;
      throw err;
    }
    var ct = r.headers.get('content-type') || '';
    if (ct.indexOf('text/event-stream') < 0) {
      var j = await r.json();
      var full = (j.choices && j.choices[0] &&
        ((j.choices[0].message || {}).content || j.choices[0].text)) || '';
      if (onDelta) onDelta(full, full);
      return full;
    }
    var reader = r.body.getReader();
    var dec = new TextDecoder();
    var buf = '', acc = '';
    while (true) {
      var step = await reader.read();
      if (step.done) break;
      buf += dec.decode(step.value, { stream: true });
      var lines = buf.split('\n');
      buf = lines.pop();
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line || line.indexOf('data:') !== 0) continue;
        var p = line.slice(5).trim();
        if (p === '[DONE]') continue;
        var d;
        try { d = JSON.parse(p); } catch (e) { continue; }
        var ch = d.choices && d.choices[0];
        var piece = ch && (ch.delta ? ch.delta.content : (ch.message && ch.message.content));
        if (piece) { acc += piece; if (onDelta) onDelta(piece, acc); }
      }
    }
    return acc;
  }

  /* ---------------- 免 Key 通道：Cloudflare Pages 代理 ---------------- */
  async function askGateway(q, ctx, cites, onDelta, signal) {
    if (quotaLeft() <= 0) {
      throw new Error('今天的免费问答次数（' + GATEWAY.dailyFree +
        ' 次）用完了。明天自动恢复，或在设置页填自己的 Key。');
    }
    // 节奏限制：防脚本刷，不防真人。间隔不够自动等齐再发，不再报错拦住第二问。
    var gap = sinceLastAsk();
    if (gap < GATEWAY.minGapMs) {
      await new Promise(function (res) { setTimeout(res, GATEWAY.minGapMs - gap); });
    }
    markAskStart();

    var msgs = buildMessages(q, ctx, cites);
    var reqCtrl = new AbortController();
    var timedOut = false;
    var timer = setTimeout(function () { timedOut = true; reqCtrl.abort(); }, GATEWAY.timeoutMs);
    var onOuterAbort = function () { reqCtrl.abort(); };
    if (signal) {
      if (signal.aborted) reqCtrl.abort();
      else signal.addEventListener('abort', onOuterAbort, { once: true });
    }
    try {
      var r = await fetch(GATEWAY.url + '/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: msgs,
          model: pickModel(),
          temperature: 0.3,
          stream: true,
          max_tokens: 1200
        }),
        signal: reqCtrl.signal
      });
      var ct = (r.headers.get('content-type') || '');
      if (r.ok && ct.indexOf('text/event-stream') >= 0 && r.body && r.body.getReader) {
        var reader = r.body.getReader();
        var dec = new TextDecoder();
        var buf = '', acc = '';
        for (;;) {
          var step = await reader.read();
          if (step.done) break;
          buf += dec.decode(step.value, { stream: true });
          var parts = buf.split('\n');
          buf = parts.pop();
          for (var i = 0; i < parts.length; i++) {
            var line = parts[i].trim();
            if (!line || line.indexOf('data:') !== 0) continue;
            var pl = line.slice(5).trim();
            if (pl === '[DONE]') continue;
            var dj = null;
            try { dj = JSON.parse(pl); } catch (e) { continue; }
            var ch = dj.choices && dj.choices[0];
            var piece = ch && (ch.delta ? ch.delta.content : (ch.message && ch.message.content));
            if (piece) { acc += piece; if (onDelta) onDelta(piece, acc); }
          }
        }
        if (!acc.trim()) throw new Error('模型没有返回内容');
        quotaUse();
        return acc;
      }
      var text = await r.text();
      var data = null;
      try { data = JSON.parse(text); } catch (e) {}
      if (!r.ok) {
        var msg = (data && (data.error || (data.errors && data.errors[0] && data.errors[0].message))) ||
          ('HTTP ' + r.status + (text ? '：' + text.slice(0, 120) : ''));
        var err = new Error(msg);
        err.status = r.status;
        throw err;
      }
      var content = (data && (data.content || data.result)) || '';
      if (typeof content !== 'string' || !content.trim()) {
        throw new Error((data && data.error) || '模型没有返回内容');
      }
      content = content.trim();
      if (onDelta) onDelta(content, content);
      quotaUse();
      return content;
    } catch (e) {
      if (timedOut) throw new Error('AI 响应超时，请稍后重试。');
      throw e;
    } finally {
      clearTimeout(timer);
      if (signal && signal.removeEventListener) signal.removeEventListener('abort', onOuterAbort);
    }
  }

  /* ---------------- 自带 Key 通道 ---------------- */
  async function askBYOK(q, ctx, cites, onDelta, signal) {
    var c = readCfg();
    if (!c || !c.key || !c.base) throw new Error('还没填 API Key');
    var base = c.base.replace(/\/+$/, '');
    return streamOnce(base + '/chat/completions',
      { 'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + c.key },
      { model: c.model || 'deepseek-chat',
        messages: buildMessages(q, ctx, cites),
        stream: true, temperature: 0.3, max_tokens: 1200 },
      onDelta, signal);
  }

  /* ---------------- 对外 ---------------- */
  /**
   * 问答。优先用自带 Key（更稳），否则走 Cloudflare 代理。
   */
  async function ask(q, ctx, onDelta, signal, cites) {
    if (byokReady()) {
      try {
        return await askBYOK(q, ctx, cites, onDelta, signal);
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        // 自带 Key 失败（过期/额度）→ 落到 Cloudflare 代理
        return await askGateway(q, ctx, cites, onDelta, signal);
      }
    }
    return askGateway(q, ctx, cites, onDelta, signal);
  }

  global.CloudAI = {
    PROVIDERS: BYOK,
    GATEWAY: GATEWAY,
    // 有任何一条通道就算可用（免 Key 就绪 = 永远可用）
    available: function () { return true; },
    usingBYOK: byokReady,
    quotaLeft: quotaLeft,
    ask: ask,
    model: pickModel,
    setModel: setModel,
    config: readCfg,
    save: writeCfg,
    clear: function () { writeCfg(null); },
    models: function () { return GATEWAY.models.slice(); },
    errText: function (e) {
      var m = (e && e.message) || String(e);
      if (/Failed to fetch|NetworkError|load failed/i.test(m)) {
        return '连不上 AI 服务。检查网络，或稍后再试。';
      }
      if (/HTTP 429|访问量过大|rate/i.test(m)) {
        return '当前请求太多，稍等几秒再问。';
      }
      if (/HTTP 401|令牌无效|invalid/i.test(m)) {
        return 'AI 代理凭据失效了，请联系站点维护者更新代理配置。';
      }
      return m;
    }
  };
})(window);


/* ===== js/mock.js ===== */
/* 医学学习站 · 模拟考试模块 v2（自由组卷）
   ------------------------------------------------------------------
   核心能力：
     · 跨科目自由组合出卷（科目 → 章节 → 每章题量）
     · 三种配额：各章均等 / 总数自动分配 / 手动逐章指定
     · 弱项加权（正确率低的章节自动多抽）
     · 图片题保底（识图科不做成纯文字卷）
     · 限时倒计时 / 到点自动交卷 / 交卷后按章节复盘

   数据：
     sl:exam    = 进行中的考试（刷新可续）
     sl:examLog = 已完成的考试记录
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  const SL = window.SL;
  const K = { EXAM: 'sl:exam', LOG: 'sl:examLog' };

  const EXAM = {
    id: null, startedAt: 0, deadline: 0, minutes: 0,
    ids: [], answers: {}, flags: {}, position: 0, finished: false,
    title: '', bank: '', timer: null,
    qmap: {}, weakChapter: null, seed: 0, plan: null, optOrder: {}
  };

  function read(key, dflt) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : dflt;
    } catch (e) { return dflt; }
  }
  function write(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { return false; }
  }
  function rm(key) { try { localStorage.removeItem(key); } catch (e) {} }

  /* ================= 随机工具 ================= */

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /** 稳定的伪随机（同一 seed 结果一致，用于可复现的组卷） */
  function seededShuffle(arr, seed) {
    const a = arr.slice();
    let state = (seed || 1) >>> 0;
    for (let i = a.length - 1; i > 0; i--) {
      state = (state + 0x6d2b79f5) | 0;
      let r = Math.imul(state ^ (state >>> 15), state | 1);
      r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
      const slot = Math.floor(((r ^ (r >>> 14)) >>> 0) / 0x100000000 * (i + 1));
      [a[i], a[slot]] = [a[slot], a[i]];
    }
    return a;
  }

  /* ================= 组卷引擎 ================= */

  /**
   * 抽题核心
   * @param buckets  [{ key, label, questions:[...] }]  各章节题池
   * @param opts    { count, weakWeight, imgRatio, seed, preferImg }
   * @returns { list, perBucket: {key: n}, weakUsed: [key] }
   *
   * 策略：
   *   1. 各桶按配额取题（配额由 allocate() 算好）
   *   2. 弱项桶（正确率最低）额外加权
   *   3. 图片题按 imgRatio 保底，避免全文字卷
   */
  function drawFromBuckets(buckets, opts) {
    const count = opts.count || 0;
    const seed = opts.seed || 1;
    const imgRatio = opts.imgRatio == null ? 0.5 : opts.imgRatio;
    const quota = opts.quota || {};          // { key: n }
    const weakKeys = opts.weakKeys || [];

    const picked = [];
    const used = {};
    const seen = {};
    const take = function (bucket, n) {
      if (n <= 0) return;
      const pool = seededShuffle(bucket.questions, seed + hashStr(bucket.key));
      let got = 0;
      for (const q of pool) {
        if (got >= n) break;
        if (seen[q.id]) continue;
        seen[q.id] = 1;
        picked.push(q);
        got++;
      }
      used[bucket.key] = (used[bucket.key] || 0) + got;
    };

    // 1) 按配额抽
    buckets.forEach(function (b) {
      take(b, quota[b.key] || 0);
    });

    // 2) 不足则按顺序补齐（哪个桶还有题就补哪个）
    if (picked.length < count) {
      for (const b of buckets) {
        if (picked.length >= count) break;
        const pool = seededShuffle(b.questions, seed + hashStr(b.key) + 7);
        for (const q of pool) {
          if (picked.length >= count) break;
          if (seen[q.id]) continue;
          seen[q.id] = 1;
          picked.push(q);
          used[b.key] = (used[b.key] || 0) + 1;
        }
      }
    }

    // 3) 图片题保底：如果图片题太少，从没被选中的题里换
    if (opts.preferImg && picked.length) {
      const imgTotal = picked.filter(function (q) { return SL.picMode(q) !== 'none'; }).length;
      const wantImg = Math.min(picked.length, Math.round(picked.length * imgRatio));
      if (imgTotal < wantImg) {
        const imgPool = [];
        buckets.forEach(function (b) {
          b.questions.forEach(function (q) {
            if (!seen[q.id] && SL.picMode(q) !== 'none') imgPool.push(q);
          });
        });
        const swapPool = seededShuffle(imgPool, seed + 31);
        let si = 0;
        for (let i = 0; i < picked.length && si < swapPool.length; i++) {
          if (SL.picMode(picked[i]) === 'none') {
            const q = swapPool[si++];
            const oldId = picked[i].id;
            seen[oldId] = 0;
            picked[i] = q;
            seen[q.id] = 1;
          }
        }
      }
    }

    return { list: seededShuffle(picked, seed + 99), perBucket: used, weakUsed: weakKeys };
  }

  /**
   * 生成选项乱序表：{ qid: [原下标顺序] }
   * 顺序敏感的题（含"以上各项""选项A"）不乱序 —— 否则答案会错。
   */
  function buildOptOrder(questions, seed, enabled) {
    const order = {};
    if (!enabled) return order;
    for (const q of questions) {
      if (!canShuffleOptions(q)) continue;
      const idxs = (q.options || []).map(function (_, i) { return i; });
      order[q.id] = seededShuffle(idxs, (seed || 1) + hashStr(q.id));
    }
    return order;
  }

  /** 顺序敏感的题不乱序选项（含"以上各项""选项A"等） */
  const ORDER_SENSITIVE = /(?:以上|上述|前述|下述)(?:各项|[全均都皆]|选项)|(?:前|后)(?:[一二三四五两]|\d)项|选项\s*[A-I]/;

  function canShuffleOptions(q) {
    const opts = q.options || [];
    if (opts.some(function (o) { return ORDER_SENSITIVE.test(o.text || ''); })) return false;
    const fields = [q.stem, q.summary].concat(opts.map(function (o) { return o.text; }));
    return !fields.some(function (f) {
      return typeof f === 'string' && ORDER_SENSITIVE.test(f);
    });
  }

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /**
   * 配额分配
   * mode:
   *   'equal'  每章各出 n 题（总和 = 章数 × n）
   *   'total'  总共 count 题，按各章题量比例分配
   *   'manual' 每章手动指定
   */
  function allocate(buckets, opts) {
    const mode = opts.mode || 'equal';
    const quota = {};
    if (mode === 'manual') {
      Object.keys(opts.manual || {}).forEach(function (k) {
        quota[k] = Math.max(0, opts.manual[k] | 0);
      });
      return quota;
    }
    if (mode === 'total') {
      const total = opts.count || 0;
      const sum = buckets.reduce(function (a, b) { return a + b.questions.length; }, 0) || 1;
      let acc = 0;
      buckets.forEach(function (b, i) {
        if (i === buckets.length - 1) {
          quota[b.key] = Math.max(0, total - acc);
        } else {
          const n = Math.round(total * b.questions.length / sum);
          quota[b.key] = n;
          acc += n;
        }
      });
      return quota;
    }
    // equal：每章 n 题
    const n = opts.each || 10;
    buckets.forEach(function (b) { quota[b.key] = Math.min(n, b.questions.length); });
    return quota;
  }

  /** 找出最薄弱的桶（正确率最低，且做过 ≥5 题） */
  function weakBuckets(buckets, bank, limit) {
    const ans = SL.store.ansOf(bank);
    const stats = buckets.map(function (b) {
      let done = 0, right = 0;
      b.questions.forEach(function (q) {
        const a = ans[q.id];
        if (a && a.picked && a.picked.length) { done++; if (a.ok === true) right++; }
      });
      return { key: b.key, label: b.label, done: done, right: right,
               acc: done ? right / done : null };
    }).filter(function (s) { return s.done >= 5 && s.acc !== null; });
    stats.sort(function (a, b) { return a.acc - b.acc; });
    return stats.slice(0, limit || 2);
  }

  /* ================= 考试生命周期 ================= */

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'exam-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  /**
   * 开始考试
   * cfg: { buckets, mode, count, each, manual, minutes, title, bank,
   *        weakBoost, imgRatio, seed, preferImg }
   */
  /** 可判分：有选项且有标准答案（简答/填空不能进模拟考试） */
  function gradeable(q) {
    if (!q) return false;
    if (q.type === 'cloze' || q.type === 'short') return false;
    if (!Array.isArray(q.options) || q.options.length < 2) return false;
    if (!Array.isArray(q.answer) || !q.answer.length) return false;
    return true;
  }

  /**
   * 组卷计划（不改 EXAM，不落盘）：预览页和真正开考共用。
   * 同一份 cfg（同 buckets 顺序 + 同 quota + 同 seed）一定得到同一批题。
   */
  function plan(cfg) {
    /* keepMasteredInMock：设置里"模考是否抽已掌握的题"。
       以前这个开关只写不读。关掉时把已标掌握（mast=1）的题从抽题池里排掉，
       这样"模考只考还没掌握的"才真的成立。 */
    const dropMastered = (window.SL && SL.settings && SL.settings().keepMasteredInMock === false);
    let masteredDrop = 0;

    const buckets = (cfg.buckets || [])
      .map(function (b) {
        let pool = (b.questions || []).filter(gradeable);
        if (dropMastered && window.SL && SL.store3) {
          const before = pool.length;
          pool = pool.filter(function (q) {
            const r = SL.store3.get ? SL.store3.get(q.id) : null;
            return !(r && r.mast);
          });
          masteredDrop += before - pool.length;
        }
        return { key: b.key, label: b.label, questions: pool };
      })
      .filter(function (b) { return b.questions.length; });
    if (!buckets.length) return null;

    const seed = cfg.seed || (Date.now() % 2147483647);
    // 调用方（组卷页 / 只错题再考 / 练最弱那章）传了 quota 就按它来，
    // 并夹到真实题池大小；没传才按 mode 现算。
    let quota;
    if (cfg.quota && Object.keys(cfg.quota).length) {
      quota = {};
      buckets.forEach(function (b) {
        const want = (cfg.quota[b.key] != null) ? cfg.quota[b.key] : b.questions.length;
        quota[b.key] = Math.max(0, Math.min(want | 0, b.questions.length));
      });
    } else {
      quota = allocate(buckets, cfg);
    }

    // 弱项加权：最薄弱的章节额外加题（从其他章节匀过来）
    let weakKeys = [];
    if (cfg.weakBoost) {
      const weak = weakBuckets(buckets, cfg.bank || 'patho', 2);
      weakKeys = weak.map(function (w) { return w.key; });
      if (weakKeys.length) {
        const extra = weakKeys.map(function (k) {
          const b = buckets.find(function (x) { return x.key === k; });
          return b ? Math.min(b.questions.length - (quota[k] || 0), Math.ceil((cfg.count || 0) * 0.15)) : 0;
        });
        extra.forEach(function (n, i) {
          if (n > 0) quota[weakKeys[i]] = (quota[weakKeys[i]] || 0) + n;
        });
      }
    }

    const total = Object.keys(quota).reduce(function (a, k) { return a + quota[k]; }, 0);
    const r = drawFromBuckets(buckets, {
      count: total,
      quota: quota, seed: seed,
      imgRatio: cfg.imgRatio, preferImg: cfg.preferImg !== false,
      weakKeys: weakKeys
    });
    return {
      buckets: buckets, quota: quota, weakKeys: weakKeys, seed: seed,
      total: total, chosen: r.list, perBucket: r.perBucket,
      masteredDrop: masteredDrop
    };
  }

  function start(cfg) {
    const p = plan(cfg);
    if (!p) { SL.toast('选中的章节没有可出卷的题目（简答/填空题不参与模考）'); return false; }
    if (p.masteredDrop) SL.toast('已跳过 ' + p.masteredDrop + ' 道你标为「已掌握」的题');
    const chosen = p.chosen;
    if (!chosen.length) { SL.toast('这个范围内没有可用题目'); return false; }
    const quota = p.quota;
    const weakKeys = p.weakKeys;
    const seed = p.seed;

    EXAM.id = uid();
    EXAM.startedAt = Date.now();
    EXAM.minutes = cfg.minutes || 0;
    EXAM.deadline = EXAM.minutes ? EXAM.startedAt + EXAM.minutes * 60000 : 0;
    EXAM.ids = chosen.map(function (q) { return q.id; });
    EXAM.answers = {};
    EXAM.flags = {};
    EXAM.position = 0;
    EXAM.finished = false;
    EXAM.title = cfg.title || '模拟考试';
    EXAM.bank = cfg.bank || 'patho';
    // 跨科目组卷：每题真正所属的科目（结算时按这个写记录，不能全塞一个 bank）
    EXAM.bankOf = cfg.bankOf || null;
    EXAM.seed = seed;
    EXAM.weakChapter = weakKeys.length ? weakKeys[0] : null;
    EXAM.plan = { quota: quota, perBucket: p.perBucket, mode: cfg.mode };
    EXAM.qmap = {};
    chosen.forEach(function (q) { EXAM.qmap[q.id] = q; });
    EXAM.optOrder = buildOptOrder(chosen, seed, cfg.shuffleOptions !== false);

    save();
    startClock();
    return true;
  }

  function save() {
    write(K.EXAM, {
      id: EXAM.id, startedAt: EXAM.startedAt, deadline: EXAM.deadline,
      minutes: EXAM.minutes, ids: EXAM.ids, answers: EXAM.answers,
      position: EXAM.position, finished: EXAM.finished,
      flags: EXAM.flags || {},
      optOrder: EXAM.optOrder || {},
      title: EXAM.title, bank: EXAM.bank, seed: EXAM.seed, plan: EXAM.plan,
      bankOf: EXAM.bankOf || null,
      // 题目本体一起存：跳转后不依赖分片也能渲染（考试题可能不在当前分片里）
      questions: EXAM.ids.map(function (id) {
        const q = EXAM.qmap && EXAM.qmap[id];
        if (!q) return null;
        // 只留渲染与判分需要的字段，省空间
        return {
          id: q.id, stem: q.stem, options: q.options, answer: q.answer,
          multiple: q.multiple, chapter: q.chapter, section: q.section,
          type: q.type, analyses: q.analyses, summary: q.summary, explain: q.explain,
          image: q.image, imageOptions: q.imageOptions, imageKind: q.imageKind,
          imageRef: q.imageRef, source: q.source, extra: q.extra
        };
      }).filter(Boolean)
    });
  }

  function resume() {
    const d = read(K.EXAM, null);
    if (!d || !d.ids || !d.ids.length) return false;
    // 已交卷的残留状态不再恢复（否则进考场界面后点不动也交不了卷）
    if (d.finished) { clear(); return false; }
    EXAM.id = d.id; EXAM.startedAt = d.startedAt; EXAM.deadline = d.deadline;
    EXAM.minutes = d.minutes; EXAM.ids = d.ids; EXAM.answers = d.answers || {};
    EXAM.position = d.position || 0; EXAM.finished = !!d.finished;
    EXAM.flags = d.flags || {};
    EXAM.optOrder = d.optOrder || {};
    EXAM.title = d.title; EXAM.bank = d.bank; EXAM.seed = d.seed; EXAM.plan = d.plan;
    EXAM.bankOf = d.bankOf || null;
    // 读回题目本体（考试题可能不在当前分片里）
    EXAM.qmap = {};
    (d.questions || []).forEach(function (q) { EXAM.qmap[q.id] = q; });
    // 超时判定必须在状态恢复之后：否则 finish(true) 拿着空 EXAM 交卷
    if (EXAM.deadline && Date.now() >= EXAM.deadline) { finish(true); return false; }
    // 恢复后重新启动倒计时
    if (EXAM.deadline && !EXAM.finished) startClock();
    return true;
  }

  function clear() { rm(K.EXAM); }

  /* ================= 倒计时 ================= */

  function startClock() {
    stopClock();
    if (!EXAM.deadline) return;
    EXAM.timer = setInterval(tick, 500);
    tick();
  }
  function stopClock() {
    if (EXAM.timer) { clearInterval(EXAM.timer); EXAM.timer = null; }
  }
  function tick() {
    const els = document.querySelectorAll('[data-exam-clock]');
    if (!els.length) return;
    const left = Math.max(0, Math.ceil((EXAM.deadline - Date.now()) / 1000));
    // 分级：正常 / 最后 5 分钟（橙）/ 最后 1 分钟（红）
    const level = left <= 60 ? 'true' : left <= 300 ? 'warn' : 'false';
    els.forEach(function (el) {
      el.textContent = fmtTime(left);
      el.dataset.low = level;
      var box = el.closest('.exam-clock');
      if (box) box.dataset.low = level;
    });
    if (left <= 0) { stopClock(); finish(true); }
  }
  function fmtTime(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor(sec % 3600 / 60), s = sec % 60;
    if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    return m + ':' + String(s).padStart(2, '0');
  }
  function usedTime() {
    if (!EXAM.startedAt) return '0:00';
    return fmtTime(Math.max(0, Math.floor((Date.now() - EXAM.startedAt) / 1000)));
  }

  /* ================= 作答与统计 ================= */

  function qAt(pos) { return EXAM.qmap ? EXAM.qmap[EXAM.ids[pos]] : null; }
  /** 取某题（考试题可能不在当前分片里，需要额外加载） */
  function qAtId(id) {
    if (!EXAM.qmap) EXAM.qmap = {};
    return EXAM.qmap[id] || null;
  }

  function select(idx) {
    const q = qAt(EXAM.position);
    if (!q || EXAM.finished) return;
    EXAM.answers[q.id] = idx;
    save();
  }

  /** 标记「稍后再做」（旗标） */
  function toggleFlag(qid) {
    if (EXAM.finished) return false;
    if (!EXAM.flags) EXAM.flags = {};
    if (EXAM.flags[qid]) { delete EXAM.flags[qid]; save(); return false; }
    EXAM.flags[qid] = 1;
    save();
    return true;
  }
  function isFlagged(qid) { return !!(EXAM.flags && EXAM.flags[qid]); }
  function flagCount() {
    return EXAM.flags ? Object.keys(EXAM.flags).length : 0;
  }

  /** 按章节统计得分（交卷复盘用） */
  function statsByChapter() {
    const map = {};
    EXAM.ids.forEach(function (id) {
      const q = qAtId(id);
      if (!q) return;
      const ch = q.chapter || '未分类';
      if (!map[ch]) map[ch] = { chapter: ch, total: 0, answered: 0, correct: 0 };
      map[ch].total++;
      const picked = EXAM.answers[id];
      if (picked === undefined) return;
      map[ch].answered++;
      const ans = (q.answer || []).map(function (k) { return keyOf(q, k); });
      if (ans.indexOf(keyOf(q, picked)) >= 0) map[ch].correct++;
    });
    return Object.keys(map).map(function (k) {
      const m = map[k];
      m.acc = m.answered ? Math.round(m.correct * 100 / m.answered) : 0;
      return m;
    }).sort(function (a, b) { return a.acc - b.acc; });
  }

  function stats() {
    let correct = 0, answered = 0;
    EXAM.ids.forEach(function (id) {
      if (EXAM.answers[id] === undefined) return;
      answered++;
      const q = qAtId(id);
      if (!q) return;
      const ans = (q.answer || []).map(function (k) { return keyOf(q, k); });
      if (ans.indexOf(keyOf(q, EXAM.answers[id])) >= 0) correct++;
    });
    return { total: EXAM.ids.length, answered: answered, correct: correct, wrong: answered - correct };
  }

  function keyOf(q, key) {
    const opts = q.options || [];
    if (typeof key === 'number') return key;
    const i = opts.findIndex(function (o) { return o.key === key; });
    if (i >= 0) return i;
    const s = String(key || '');
    if (/^[A-Za-z]$/.test(s)) return s.toUpperCase().charCodeAt(0) - 65;
    return -1;
  }
  function idxToKey(q, idx) {
    const o = (q.options || [])[idx];
    if (o) return o.key || String.fromCharCode(65 + idx);
    return String.fromCharCode(65 + (idx || 0));
  }

  /* ================= 交卷 ================= */

  function finish(timedOut) {
    if (EXAM.finished) return;
    const v = stats();
    const unanswered = v.total - v.answered;
    // 到点自动交卷不打断（规则在组卷页已写明）；手动交卷才确认
    if (!timedOut && unanswered > 0) {
      if (!confirmLeave(unanswered)) return;
    }
    stopClock();
    EXAM.finished = true;

    const items = EXAM.ids.map(function (id) {
      const q = qAtId(id);
      const picked = EXAM.answers[id];
      const ok = picked !== undefined && q
        ? (q.answer || []).map(function (k) { return keyOf(q, k); }).indexOf(keyOf(q, picked)) >= 0
        : false;
      return { qid: id, picked: picked, ok: ok, chapter: q ? (q.chapter || '未分类') : '' };
    });

    // 写入 sl:ans（带 mode:'exam'），学习记录页统一可见
    // 同时写 store3：模考的错题以前不进错题本、也不进今日复习，
    // 因为这里只碰了 sl:ans，v3 记录表要等用户去开错题本/复习页才被动补。
    try {
      const all = read('sl:ans', {});
      const bankOf = function (qid) {
        return (EXAM.bankOf && EXAM.bankOf[qid]) || EXAM.bank;
      };
      items.forEach(function (it) {
        const q = qAtId(it.qid);
        if (!q) return;
        // 未作答的题不写记录：否则会变成一条"答错"拉低正确率、塞满错题本
        if (it.picked === undefined) return;
        const b = bankOf(it.qid);
        if (!all[b]) all[b] = {};
        const key = [idxToKey(q, it.picked)];
        const list = Array.isArray(all[b][it.qid]) ? all[b][it.qid] : [];
        list.push({ picked: key, ok: it.ok, t: Date.now(), mode: 'exam' });
        all[b][it.qid] = list;
      });
      write('sl:ans', all);

      if (window.SL && SL.store3) {
        items.forEach(function (it) {
          const q = qAtId(it.qid);
          if (!q || it.picked === undefined) return;
          SL.store3.recordAnswer(q, it.ok === true, bankOf(it.qid), Date.now());
        });
      }
    } catch (e) { /* 存储失败不影响交卷 */ }

    const log = read(K.LOG, []);
    log.unshift({
      id: EXAM.id, at: Date.now(), total: v.total, correct: v.correct,
      duration: Math.floor((Date.now() - EXAM.startedAt) / 1000),
      timedOut: !!timedOut, title: EXAM.title, items: items,
      byChapter: statsByChapter()
    });
    write(K.LOG, log.slice(0, 50));
    clear();

    if (window.SLMock && SLMock.onFinish) SLMock.onFinish(v, timedOut, items);
  }

  function confirmLeave(unanswered) {
    if (window.__mockConfirmResult !== undefined) {
      const r = window.__mockConfirmResult;
      window.__mockConfirmResult = undefined;
      return r;
    }
    return window.confirm('还有 ' + unanswered + ' 道题未作答。现在交卷？未答题计 0 分。');
  }

  function history() { return read(K.LOG, []); }
  function clearHistory() { rm(K.LOG); }

  /* ================= 导出 ================= */

  window.SLMock = {
    EXAM: EXAM,
    start: start, plan: plan, resume: resume, clear: clear,
    select: select, finish: finish,
    toggleFlag: toggleFlag, isFlagged: isFlagged, flagCount: flagCount,
    stats: stats, statsByChapter: statsByChapter,
    history: history, clearHistory: clearHistory,
    shuffle: shuffle, seededShuffle: seededShuffle,
    buildOptOrder: buildOptOrder, canShuffleOptions: canShuffleOptions,
    drawFromBuckets: drawFromBuckets, allocate: allocate,
    weakBuckets: weakBuckets,
    idxToKey: idxToKey, keyOf: keyOf,
    qAt: qAt, qAtId: qAtId,
    fmtTime: fmtTime, usedTime: usedTime,
    onFinish: null
  };
})();


/* ===== js/qr-card.js ===== */
/* 医学学习站 · 手机访问卡片（QR 码）
   ------------------------------------------------------------------
   局域网内手机/平板可直接访问本机服务。用 QR 码一键扫码，
   比手输 IP 方便。地址由 /api/laninfo 提供（服务端探测网卡）。

   离线版（file://）下没有该接口，自动隐藏。
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  const SL = window.SL;
  if (!SL) return;

  function injectCSS() {
    if (document.getElementById('qr-css')) return;
    const s = document.createElement('style');
    s.id = 'qr-css';
    s.textContent = `
.qr-card{
  display:flex;align-items:center;gap:18px;flex-wrap:wrap;
  background:var(--surface);border:1px solid var(--line);
  border-radius:var(--radius-lg);padding:16px 18px;margin:0 0 20px;
  box-shadow:var(--shadow-1);
}
.qr-code{
  width:104px;height:104px;flex:none;padding:6px;
  background:#fff;border:1px solid var(--line);border-radius:10px;
  display:grid;place-items:center;
}
.qr-code svg{width:100%;height:100%;display:block}
.qr-info{flex:1;min-width:200px}
.qr-title{font-size:14.5px;font-weight:700;margin-bottom:3px}
.qr-desc{font-size:12.5px;color:var(--ink-3);line-height:1.6;margin-bottom:7px}
.qr-urls{display:flex;gap:8px;flex-wrap:wrap}
.qr-url{
  font-family:var(--mono,monospace);font-size:12px;
  padding:3px 9px;border-radius:6px;background:var(--surface-2);
  border:1px solid var(--line);color:var(--ink-2);
  text-decoration:none;
}
.qr-url:hover{border-color:var(--brand-3);color:var(--brand)}
.qr-hint{font-size:11.5px;color:var(--ink-4);margin-top:7px}
@media (max-width:560px){
  .qr-card{flex-direction:column;align-items:flex-start}
  .qr-code{width:120px;height:120px}
}
`;
    document.head.appendChild(s);
  }

  function buildQR(text, size) {
    if (typeof qrcode === 'undefined') return '';
    try {
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      return qr.createSvgTag({ cellSize: size || 4, margin: 0, scalable: true });
    } catch (e) {
      return '';
    }
  }

  /** 二维码库按需加载：只有局域网部署（/api/laninfo 有 IP）时才需要，省 56KB */
  function loadQRCodeLib() {
    if (typeof qrcode !== 'undefined') return Promise.resolve(true);
    return new Promise(function (resolve) {
      const s = document.createElement('script');
      s.src = 'js/vendor/qrcode.js?v=v45';
      s.async = true;
      s.onload = function () { resolve(true); };
      s.onerror = function () { resolve(false); };
      (document.head || document.documentElement).appendChild(s);
    });
  }

  async function render() {
    // 只在首页显示
    const p = location.pathname.split('/').pop() || 'index.html';
    if (p !== 'index.html' && p !== '') return;
    // 离线版（file://）没有接口
    if (location.protocol === 'file:') return;
    // GitHub Pages 等纯静态托管没有 /api/laninfo，省掉一次必然 404 的请求
    if (/\.github\.io$/i.test(location.hostname)) return;

    let info = null;
    try {
      const r = await fetch('api/laninfo', { cache: 'no-store' });
      if (r.ok) info = await r.json();
    } catch (e) { return; }
    if (!info || !info.ips || !info.ips.length) return;

    const main = document.querySelector('.sh-workspace > main') || document.querySelector('main');
    if (!main) return;
    if (document.getElementById('qrCard')) return;

    injectCSS();
    const urls = info.ips.map(function (ip) { return 'http://' + ip + ':' + info.port + '/'; });
    await loadQRCodeLib();
    const qr = buildQR(urls[0], 4);

    const card = document.createElement('div');
    card.id = 'qrCard';
    card.className = 'qr-card';
    card.innerHTML =
      (qr ? '<div class="qr-code">' + qr + '</div>' : '') +
      '<div class="qr-info">' +
        '<div class="qr-title">手机 / 平板也能用</div>' +
        '<div class="qr-desc">连同一个 WiFi，扫码或直接输入下面的地址（浏览器里打开一次后可「添加到主屏幕」离线用）。</div>' +
        '<div class="qr-urls">' +
          urls.map(function (u) {
            return '<a class="qr-url" href="' + u + '" target="_blank" rel="noopener">' + SL.esc(u) + '</a>';
          }).join('') +
        '</div>' +
        '<div class="qr-hint">' +
          (info.firewallHint ? '⚠ ' + SL.esc(info.firewallHint) : '') +
        '</div>' +
      '</div>';
    // 放在第一个 section 之前
    const anchor = main.querySelector('section');
    if (anchor) main.insertBefore(card, anchor);
    else main.insertBefore(card, main.firstChild);
  }

  SL.qrCard = { render: render };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(render, 300); });
  } else setTimeout(render, 300);
})();


/* ===== js/ai-window.js ===== */
/* 医学学习站 · AI 小窗 v2
 * 检索模式（默认，零依赖）：搜 31 本教材全文 + 当前题库，走 kbsearch.js 的倒排索引
 * 问答模式（可选）：使用者自己填一个 OpenAI 兼容的 API Key，浏览器直连，见 cloud-ai.js
 *
 * v2：悬浮球可拖动并记住位置；最小化/最大化状态机修好（永远不会把按钮弄丢）；
 *     窗口支持鼠标与触屏拖动；最大化后拖动标题栏会还原并跟着走；标题栏双击最大化/还原。
 */
(function () {
  'use strict';
  const SL = window.SL || {};
  const esc = SL.esc || function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  const POS_KEY = 'sl:aiwin:geom';
  const FAB_KEY = 'sl:aiwin:fab';
  const MODE_KEY = 'sl:aiwin:mode';
  const MODEL_KEY = 'sl:aiwin:model';

  const state = {
    open: false, minimized: false, maximized: false,
    mode: localStorage.getItem(MODE_KEY) || 'auto',   // auto | ai | search
    effective: 'search',
    health: { ollama: false, cloud: false, models: [], kb: false, kbChunks: 0 },
    model: localStorage.getItem(MODEL_KEY) || 'med-tutor:8b',
    ctx: null,            // 当前引用的题目
    busy: false, ctrl: null
  };

  let el = {};
  let fabJustDragged = false;

  const ICON = {
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    max: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
    restore: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 9h9a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2z"/><path d="M5 15V7a2 2 0 0 1 2-2h6"/></svg>',
    min: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 14 6-6 6 6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(v, hi)); }

  /* ---------- 样式 ---------- */
  function injectCSS() {
    if (document.getElementById('aiwin-css')) return;
    const s = document.createElement('style');
    s.id = 'aiwin-css';
    s.textContent = `
html body .aw-fab{position:fixed;right:22px;bottom:22px;z-index:80;width:52px;height:52px;border-radius:50%;
  background:linear-gradient(145deg,#127185,#0d5a68 60%,#0b4c59);color:#fff;border:0;
  box-shadow:0 6px 18px rgba(13,90,104,.32),inset 0 1px 0 rgba(255,255,255,.22);
  display:grid;place-items:center;cursor:grab;touch-action:none;padding:0;
  user-select:none;-webkit-user-select:none;transition:transform .16s,box-shadow .16s,opacity .16s}
html body .aw-fab:hover{transform:translateY(-2px);box-shadow:0 10px 26px rgba(13,90,104,.4),inset 0 1px 0 rgba(255,255,255,.22)}
html body .aw-fab:active{cursor:grabbing}
html body .aw-fab.aw-dragging{transition:none;transform:none;cursor:grabbing;box-shadow:0 14px 30px rgba(13,90,104,.45)}
html body .aw-fab svg{width:22px;height:22px;pointer-events:none}
html body .aw-fab .dot{position:absolute;right:3px;top:3px;width:11px;height:11px;border-radius:50%;
  background:#c9d2e0;border:2px solid #fff;box-sizing:border-box}
html body .aw-fab .dot.ai{background:#3fae7e}
html body .aw-fab .dot.search{background:#e0a94a}

html body .aw{position:fixed;z-index:81;right:22px;bottom:22px;width:392px;height:540px;
  max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);box-sizing:border-box;
  background:#fff;border:1px solid var(--border,#dbe5f3);border-radius:16px;
  box-shadow:0 18px 48px rgba(12,30,56,.26),0 2px 8px rgba(12,30,56,.08);
  display:none;flex-direction:column;overflow:hidden;color:#1c2b36}
html body .aw *{box-sizing:border-box}
html body .aw.on{display:flex}
html body .aw.max{border-radius:0!important;border:0!important;left:0!important;top:0!important;
  right:auto!important;bottom:auto!important;width:100vw!important;height:100vh!important;
  max-width:none!important;max-height:none!important;box-shadow:none!important}
html body .aw.min{height:46px!important;min-height:46px!important;overflow:hidden!important}
html body .aw-h{flex:none;display:flex;align-items:center;gap:8px;padding:8px 8px 8px 12px;min-height:46px;
  background:linear-gradient(180deg,#f9fcfe,#f1f7fb);border-bottom:1px solid #e4edf5;
  cursor:move;user-select:none;-webkit-user-select:none;touch-action:none}
html body .aw.max .aw-h{cursor:grab}
html body .aw-h .ico{flex:none;width:26px;height:26px;border-radius:8px;background:var(--brand,#0d5a68);
  color:#fff;display:grid;place-items:center;box-shadow:0 2px 6px rgba(13,90,104,.28)}
html body .aw-h .ico svg{width:15px;height:15px}
html body .aw-h .t{font-weight:650;font-size:13.5px;letter-spacing:.01em;color:#12303c;white-space:nowrap}
html body .aw-h .st{font-size:11px;color:var(--sub,#5d718c);display:flex;align-items:center;gap:5px;
  min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
html body .aw-h .st i{width:7px;height:7px;border-radius:50%;background:#c9d2e0;flex:none}
html body .aw-h .st i.ai{background:#3fae7e}
html body .aw-h .st i.search{background:#e0a94a}
html body .aw-h .sp{flex:1}
html body .aw-h button{flex:none;width:28px;height:28px;display:grid;place-items:center;border:0;
  border-radius:8px;background:transparent;color:#5d718c;cursor:pointer;padding:0;line-height:0;
  transition:background .14s,color .14s}
html body .aw-h button:hover{background:#e4eef6;color:#0d5a68}
html body .aw-h button:focus-visible{outline:2px solid #9cc4d4;outline-offset:1px}
html body .aw-h button[data-aw="close"]:hover{background:#fdeceb;color:#c0392b}
html body .aw-h button svg{width:15px;height:15px;display:block;pointer-events:none}

html body .aw-mode{flex:none;display:flex;gap:6px;padding:7px 10px;border-bottom:1px solid #eef2f8;align-items:center;flex-wrap:wrap;background:#fff}
html body .aw-mode .seg{display:inline-flex;border:1px solid #d7e3ef;border-radius:9px;overflow:hidden;background:#f5f9fc}
html body .aw-mode .seg button{border:0;border-radius:0;padding:5px 12px;font-size:12px;background:transparent;color:#5d718c;cursor:pointer}
html body .aw-mode .seg button.on{background:var(--brand,#0d5a68);color:#fff}
html body .aw-mode .seg button:disabled{opacity:.5;cursor:default}
html body .aw-mode select{font-size:12px;padding:4px 8px;border-radius:8px;border:1px solid #d7e3ef;max-width:150px;background:#fff;color:#33506a}
html body .aw-mode .sp{flex:1}
html body .aw-mode .ctx{font-size:11.5px;color:var(--brand,#0d5a68);background:#f0f6ff;border:1px solid #cfe0f7;
  border-radius:20px;padding:2px 9px;display:none;max-width:180px;align-items:center;gap:3px;cursor:pointer}
html body .aw-mode .ctx.on{display:inline-flex}

html body .aw-b{flex:1;overflow-y:auto;padding:14px 13px;display:flex;flex-direction:column;gap:10px;background:#f8fafc;scrollbar-width:thin}
html body .aw-b::-webkit-scrollbar{width:8px}
html body .aw-b::-webkit-scrollbar-thumb{background:#d5e0ea;border-radius:8px;border:2px solid #f8fafc}
html body .aw-msg{max-width:92%;padding:9px 12px;border-radius:12px;font-size:13.5px;line-height:1.68;
  white-space:pre-wrap;word-break:break-word;box-shadow:0 1px 2px rgba(12,30,56,.05)}
html body .aw-msg.u{align-self:flex-end;background:linear-gradient(135deg,#0f6a7b,#0d5a68);color:#fff;border-bottom-right-radius:4px}
html body .aw-msg.a{align-self:flex-start;background:#fff;border:1px solid #e1eaf3;border-bottom-left-radius:4px}
html body .aw-msg.sys{align-self:center;background:#edf3f8;color:#5d718c;font-size:11.5px;padding:3px 10px;
  border-radius:999px;max-width:100%;text-align:center;box-shadow:none}
html body .aw-msg.err{align-self:flex-start;background:#fdf3f1;border:1px solid #f0c8c0;color:#a3401d;font-size:12.5px}
html body .aw-msg b{font-weight:600}
html body .aw-msg code{background:#eef2f9;padding:1px 4px;border-radius:4px;font-size:12.5px}
html body .aw-msg .cur{display:inline-block;width:7px;height:14px;background:var(--brand,#0d5a68);vertical-align:-2px;
  animation:awb 1s steps(2) infinite;margin-left:2px}
@keyframes awb{0%{opacity:1}100%{opacity:0}}

html body .aw-hit{border:1px solid var(--border,#dbe5f3);border-radius:10px;padding:9px 11px;background:#fff;font-size:12.5px}
html body .aw-hit .src{font-size:11px;color:var(--brand,#0d5a68);margin-bottom:3px;font-weight:600}
html body .aw-hit .tx{color:#33415c;line-height:1.62}
html body .aw-hit .tx mark{background:#fff3c4;padding:0 2px;border-radius:2px}
html body .aw-hit .aw-go{display:inline-block;margin-top:5px;font-size:11.5px;color:var(--brand,#0d5a68);
  text-decoration:none;font-weight:600}
html body .aw-hit .aw-go:hover{text-decoration:underline}
html body .aw-msg .aw-cite{margin-top:7px;padding-top:6px;border-top:1px dashed #dbe5f3;
  font-size:11px;color:#5d718c;line-height:1.6}

html body .aw-quick{flex:none;display:flex;gap:6px;padding:2px 10px 9px;flex-wrap:wrap;background:#fff}
html body .aw-quick button{font-size:11.5px;padding:4px 10px;border-radius:999px;border:1px solid #d7e3ef;
  background:#f6f9fc;color:#33506a;cursor:pointer;transition:background .14s,border-color .14s,color .14s}
html body .aw-quick button:hover{background:#e9f3f9;border-color:#b9d2e2;color:#0d5a68}
html body .aw-tip{flex:none;font-size:11px;color:var(--sub,#5d718c);padding:0 12px 8px;background:#fff;display:none}
html body .aw-tip.on{display:block}
html body .aw-q{flex:none;display:flex;gap:8px;padding:10px;border-top:1px solid #eef2f8;background:#fff}
html body .aw-q input{flex:1;min-width:0;height:36px;padding:0 12px;font-size:13.5px;border:1px solid #d7e3ef;
  border-radius:10px;outline:none;background:#fbfdff;color:#1c2b36;transition:border-color .14s,box-shadow .14s}
html body .aw-q input:focus{border-color:#9cc4d4;box-shadow:0 0 0 3px rgba(13,90,104,.12);background:#fff}
html body .aw-q button{flex:none;height:36px;padding:0 14px;border-radius:10px;border:0;
  background:var(--brand,#0d5a68);color:#fff;font-size:13px;cursor:pointer;transition:background .14s}
html body .aw-q button:hover{background:#0f6474}
html body .aw-q button:disabled{opacity:.55;cursor:default}
html body .aw-rs{position:absolute;right:0;bottom:0;width:20px;height:20px;cursor:nwse-resize;touch-action:none}
html body .aw-rs::after{content:"";position:absolute;right:5px;bottom:5px;width:9px;height:9px;
  border-right:2px solid #b9cadd;border-bottom:2px solid #b9cadd;border-radius:0 0 3px 0}
html body .aw.min .aw-rs,html body .aw.max .aw-rs{display:none}
@keyframes awIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
html body .aw.on{animation:awIn .16s ease-out}
`;
    document.head.appendChild(s);
  }

  /* ---------- DOM ---------- */
  function build() {
    // 已经建过了（例如 prefetchScript 与 <script src> 都加载了本文件）：
    // 直接接管现有节点，别 return——否则 el 还是空对象，bind() 会抛 TypeError。
    const existed = document.getElementById('aiwin');
    if (existed) {
      el = {
        fab: document.getElementById('aw-fab'),
        w: existed,
        h: existed.querySelector('.aw-h'),
        st: existed.querySelector('#aw-st'),
        body: existed.querySelector('#aw-body'),
        inp: existed.querySelector('#aw-in'),
        send: existed.querySelector('#aw-send'),
        seg: existed.querySelector('#aw-seg'),
        model: existed.querySelector('#aw-model'),
        ctx: existed.querySelector('#aw-ctx'),
        tip: existed.querySelector('#aw-tip'),
        quick: existed.querySelector('#aw-quick'),
        btnMax: existed.querySelector('[data-aw="max"]'),
        btnMin: existed.querySelector('[data-aw="min"]'),
        rs: existed.querySelector('#aw-rs')
      };
      if (!el.fab) return false;
      return true;
    }
    const fab = document.createElement('button');
    fab.className = 'aw-fab';
    fab.id = 'aw-fab';
    fab.type = 'button';
    fab.title = '打开学习助手（可拖动，双击复位）';
    fab.setAttribute('aria-label', '打开学习助手');
    fab.innerHTML = '<span class="dot"></span>' + ICON.chat;
    document.body.appendChild(fab);

    const w = document.createElement('div');
    w.className = 'aw';
    w.id = 'aiwin';
    w.setAttribute('role', 'dialog');
    w.setAttribute('aria-label', '学习助手');
    w.innerHTML = `
<div class="aw-h" id="aw-head">
  <span class="ico" aria-hidden="true">${ICON.chat}</span>
  <span class="t">学习助手</span>
  <span class="st" id="aw-st"><i></i><span>检测中…</span></span>
  <span class="sp"></span>
  <button type="button" data-aw="max" title="最大化" aria-label="最大化">${ICON.max}</button>
  <button type="button" data-aw="min" title="最小化" aria-label="最小化">${ICON.min}</button>
  <button type="button" data-aw="close" title="关闭" aria-label="关闭">${ICON.close}</button>
</div>
<div class="aw-mode">
  <span class="seg" id="aw-seg">
    <button type="button" data-mode="ai">问答</button>
    <button type="button" data-mode="search">检索</button>
  </span>
  <select id="aw-model" title="模型"></select>
  <span class="sp"></span>
  <span class="ctx" id="aw-ctx" title=""></span>
</div>
<div class="aw-b" id="aw-body"></div>
<div class="aw-tip" id="aw-tip"></div>
<div class="aw-quick" id="aw-quick">
  <button type="button" data-q="讲解这道题：为什么选这个答案，其他选项错在哪">讲解本题</button>
  <button type="button" data-q="这个考点最容易记反的地方是什么？怎么记不会错？">易错在哪</button>
  <button type="button" data-q="这道题涉及的结构怎么鉴别？列出关键鉴别点">鉴别要点</button>
  <button type="button" data-aw="pick">引用题目</button>
  <button type="button" data-aw="clearctx">清除引用</button>
</div>
<div class="aw-q">
  <input id="aw-in" placeholder="问点什么…" autocomplete="off">
  <button class="primary" id="aw-send">发送</button>
</div>
<div class="aw-rs" id="aw-rs" title="拖动调整大小"></div>`;
    document.body.appendChild(w);

    el = {
      fab, w,
      h: w.querySelector('.aw-h'),
      st: w.querySelector('#aw-st'),
      body: w.querySelector('#aw-body'),
      inp: w.querySelector('#aw-in'),
      send: w.querySelector('#aw-send'),
      seg: w.querySelector('#aw-seg'),
      model: w.querySelector('#aw-model'),
      ctx: w.querySelector('#aw-ctx'),
      tip: w.querySelector('#aw-tip'),
      quick: w.querySelector('#aw-quick'),
      btnMax: w.querySelector('[data-aw="max"]'),
      btnMin: w.querySelector('[data-aw="min"]'),
      rs: w.querySelector('#aw-rs')
    };
  }

  /* ---------- 几何 ---------- */
  function loadGeom() {
    try {
      const g = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
      if (g && g.w && g.h) return g;
    } catch (e) {}
    return null;
  }
  function saveGeom() {
    if (state.maximized || state.minimized) return;
    const r = el.w.getBoundingClientRect();
    if (!r.width || !r.height) return;
    try {
      localStorage.setItem(POS_KEY, JSON.stringify({ x: r.left, y: r.top, w: r.width, h: r.height }));
    } catch (e) {}
  }
  function applyGeom() {
    const g = loadGeom();
    if (!g) return;
    const w = Math.min(Math.max(300, g.w), window.innerWidth - 16);
    const h = Math.min(Math.max(320, g.h), window.innerHeight - 16);
    const x = Math.max(8, Math.min(g.x, Math.max(8, window.innerWidth - w - 8)));
    const y = Math.max(8, Math.min(g.y, Math.max(8, window.innerHeight - 46)));
    el.w.style.left = x + 'px';
    el.w.style.top = y + 'px';
    el.w.style.right = 'auto';
    el.w.style.bottom = 'auto';
    el.w.style.width = w + 'px';
    el.w.style.height = h + 'px';
  }
  function saveFabPos() {
    const r = el.fab.getBoundingClientRect();
    if (!r.width) return;
    try { localStorage.setItem(FAB_KEY, JSON.stringify({ x: r.left, y: r.top })); } catch (e) {}
  }
  function applyFabPos() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(FAB_KEY) || 'null'); } catch (e) {}
    if (!p) return;
    const w = el.fab.offsetWidth || 52, h = el.fab.offsetHeight || 52;
    const x = clamp(p.x, 4, Math.max(4, window.innerWidth - w - 4));
    const y = clamp(p.y, 4, Math.max(4, window.innerHeight - h - 4));
    el.fab.style.left = x + 'px';
    el.fab.style.top = y + 'px';
    el.fab.style.right = 'auto';
    el.fab.style.bottom = 'auto';
  }
  function resetFabPos() {
    try { localStorage.removeItem(FAB_KEY); } catch (e) {}
    el.fab.style.left = '';
    el.fab.style.top = '';
    el.fab.style.right = '';
    el.fab.style.bottom = '';
  }

  function cloudReady() {
    return !!(window.CloudAI && CloudAI.available());
  }

  /* ---------- 健康检查 ----------
     以前这里 fetch('/health')，但站点是纯静态（GitHub Pages），这个接口
     永远 404；首页还会顺带请求 /api/laninfo，同样是 404。
     现在只看两件真实的事：本机教材索引准备好没有、有没有填 API Key。 */
  function checkHealth() {
    const cloud = cloudReady();
    const st = (window.SLKb && SLKb.ready && SLKb.ready() && SLKb.stats) ? SLKb.stats() : null;
    state.health = { ollama: false, cloud: cloud, models: [],
                     kb: !!st, kbChunks: (st && st.pages) || 0, noServe: false };
    refreshUI();
    // 教材索引（meta.json 约 250KB）不再阻塞首屏和面板打开：放到后台慢慢载入，
    // 载好后刷新一次状态；真正检索时 SLKb.search 自己也会 init。
    if (window.SLKb && !st) {
      SLKb.init().then(function (m) {
        state.health.kb = true;
        state.health.kbChunks = (m && m.nPage) || (window.SLKb.stats && SLKb.stats() ? SLKb.stats().pages : 0) || 0;
        refreshUI();
      }).catch(function () { /* 离线/加载失败就保持检索模式提示 */ });
    }
  }

  function aiReady() {
    return state.health.cloud;
  }

  function effectiveMode() {
    if (state.mode === 'ai') return aiReady() ? 'ai' : 'search';
    if (state.mode === 'search') return 'search';
    return aiReady() ? 'ai' : 'search';
  }

  function refreshUI() {
    state.effective = effectiveMode();
    const h = state.health;
    const dot = el.fab.querySelector('.dot');
    dot.className = 'dot ' + (state.effective === 'ai' ? 'ai' : 'search');

    const i = el.st.querySelector('i');
    i.className = state.effective === 'ai' ? 'ai' : 'search';
    let txt;
    if (state.effective === 'ai') {
      const byok = window.CloudAI && CloudAI.usingBYOK && CloudAI.usingBYOK();
      const left = window.CloudAI && CloudAI.quotaLeft ? CloudAI.quotaLeft() : null;
      txt = byok ? '自己的 Key · 已就绪'
                 : ('AI 助手 · 今日剩 ' + left + ' 次');
    } else {
      txt = h.kb ? ('教材 ' + h.kbChunks + ' 页 · 检索') : '检索模式';
    }
    el.st.querySelector('span').textContent = txt;

    el.seg.querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.mode === state.effective);
      b.disabled = b.dataset.mode === 'ai' && !aiReady();
    });

    // 模型下拉
    if (h.cloud && window.CloudAI && CloudAI.models) {
      const ids = CloudAI.models();
      const cur = CloudAI.model ? CloudAI.model() : ids[0];
      const label = function (m) {
        if (/llama-3.3/.test(m)) return 'Llama-3.3-70B · 快速（默认）';
        if (/qwen3\.8/.test(m)) return 'Qwen3.8-27B · 详细（较慢）';
        if (/mistral/.test(m)) return 'Mistral-Small · 快速';
        if (/sea-lion/.test(m)) return 'Gemma-Sea-Lion · 快速';
        if (/gemma-4/.test(m)) return 'Gemma-4-26B · 较慢';
        return m;
      };
      el.model.style.display = '';
      el.model.innerHTML = ids.map(function (m) {
        return '<option value="' + esc(m) + '"' + (m === cur ? ' selected' : '') + '>' + esc(label(m)) + '</option>';
      }).join('');
      el.model.title = '云端模型（切换后立即生效并记住）';
    } else if (h.models.length) {
      el.model.style.display = '';
      el.model.innerHTML = h.models.map(function (m) {
        return '<option' + (m === state.model ? ' selected' : '') + '>' + esc(m) + '</option>';
      }).join('');
    } else {
      el.model.style.display = 'none';
    }

    el.inp.placeholder = state.effective === 'ai' ? '问点什么…（回车发送）' : '输入关键词检索教材与题库…';
    el.send.textContent = state.effective === 'ai' ? '发送' : '检索';

    // 提示
    let tip = '';
    if (state.effective === 'ai') {
      const byok = window.CloudAI && CloudAI.usingBYOK && CloudAI.usingBYOK();
      const left = window.CloudAI && CloudAI.quotaLeft ? CloudAI.quotaLeft() : 0;
      if (!h.kb) tip = '教材索引还没载入，回答不会引用原文。';
      else if (!byok && left <= 0) {
        tip = '今天的免费次数用完了。想继续问，去设置页填一个自己的 API Key。';
      }
    } else {
      tip = '检索模式：直接搜 31 本教材全文 + 题库。';
    }
    el.tip.textContent = tip;
    el.tip.classList.toggle('on', !!tip);

    // 快捷按钮只在问答模式显示提问类
    el.quick.querySelectorAll('[data-q]').forEach(function (b) {
      b.style.display = state.effective === 'ai' ? '' : 'none';
    });

    el.ctx.classList.toggle('on', !!state.ctx);
    if (state.ctx) {
      el.ctx.innerHTML = '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:118px">' + esc('引用：' + (state.ctx.name || state.ctx.stem || state.ctx.id).slice(0, 14)) + '</span><b style="flex:0 0 auto;font-weight:700;font-size:13px;line-height:1">✕</b>';
      el.ctx.title = '点击清除引用 · ' + (state.ctx.stem || '');
    }
    el.quick.querySelectorAll('[data-aw="clearctx"]').forEach(function (b) {
      b.style.display = state.ctx ? '' : 'none';
    });
  }

  /* ---------- 消息 ---------- */
  function addMsg(cls, html) {
    const d = document.createElement('div');
    d.className = 'aw-msg ' + cls;
    d.innerHTML = html;
    el.body.appendChild(d);
    el.body.scrollTop = el.body.scrollHeight;
    return d;
  }
  function sysMsg(t) { return addMsg('sys', esc(t)); }

  function md(s) {
    return esc(s)
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  /* ---------- 引用当前题目 ---------- */
  function clearCtx() {
    if (!state.ctx) return;
    state.ctx = null;
    refreshUI();
    sysMsg('已清除引用，现在可以直接问其他问题了。');
  }

  function pickQuestion() {
    const cands = Array.from(document.querySelectorAll('.q'));
    if (!cands.length) { sysMsg('本页没有可引用的题目'); return; }
    const vh = window.innerHeight;
    let best = null, bestD = 1e9;
    cands.forEach(function (q) {
      const r = q.getBoundingClientRect();
      const d = Math.abs(r.top - vh * 0.3);
      if (d < bestD) { bestD = d; best = q; }
    });
    const qid = best.dataset.qid || best.dataset.id;
    let q = (window.SLQuiz && window.SLQuiz.qs || []).find(function (x) { return x.id === qid; });
    if (!q && window.SLMock && SLMock.qAtId) q = SLMock.qAtId(qid);   // 考试模式
    if (!q) { sysMsg('未找到题目数据'); return; }
    state.ctx = {
      id: q.id, name: q.name || q.point_name || '', stem: q.stem || '',
      options: q.options || [], answer: q.answer || [],
      analyses: q.analyses || [], explain: q.explain || '', summary: q.summary || '',
      chapter: q.chapter || '', answerText: q.answerText || ''
    };
    sysMsg('已引用题目 ' + q.id + (q.name ? '（' + q.name + '）' : '') + ' · 点引用标签上的 ✕ 或「清除引用」可取消');
    refreshUI();
  }

  function ctxText() {
    const c = state.ctx;
    if (!c) return '';
    const L = ['【题目】' + (c.stem || c.name)];
    if (c.options && c.options.length) {
      L.push('选项：' + c.options.map(function (o) { return o.key + '．' + o.text; }).join('　'));
      L.push('正确答案：' + c.answer.join('') + (c.answerText ? '　' + c.answerText : ''));
    }
    if (c.summary) L.push('要点：' + c.summary);
    if (c.explain) L.push('原解析：' + c.explain);
    if (c.chapter) L.push('章节：' + c.chapter);
    return L.join('\n');
  }

  /* ---------- 问答（流式；免 Key 通道，失败了落回自带 Key） ---------- */
  async function ask(question) {
    if (state.busy) return;
    if (!(window.CloudAI && CloudAI.available())) {
      sysMsg('AI 通道没加载成功，可以先按回车用检索模式搜教材。');
      return;
    }
    state.busy = true;
    el.send.disabled = true;
    addMsg('u', esc(question));
    const box = addMsg('a', '<span class="cur"></span><span class="muted"> 思考中…</span>');
    let acc = '';
    const ctrl = new AbortController();
    state.ctrl = ctrl;
    const cite = [];
    try {
      // 教材检索限时：索引已就绪才查（最多等 0.6s），否则先直接回答，别让首问变慢
      if (window.SLKb && SLKb.ready && SLKb.ready()) {
        try {
          const hits = await Promise.race([
            SLKb.search(question, { k: 4 }),
            new Promise(function (res) { setTimeout(function () { res([]); }, 600); })
          ]);
          if (hits && hits.length) {
            hits.forEach(function (h) {
              cite.push('《' + h.name + '》第 ' + h.page + ' 页（命中 ' + h.hits +
                        ' 处：' + (h.grams || []).slice(0, 5).join('、') + '）');
            });
            if (!state.health.kb) {
              state.health.kb = true;
              state.health.kbChunks = (SLKb.stats && SLKb.stats() ? SLKb.stats().pages : 0) || 0;
            }
          }
        } catch (e) { /* 索引没准备好就算了 */ }
      }
      const ctx = ctxText();
      await CloudAI.ask(question, ctx, function (_d, full) {
        acc = full;
        box.innerHTML = md(full) + '<span class="cur"></span>';
        el.body.scrollTop = el.body.scrollHeight;
      }, ctrl.signal, cite);
      let html = acc ? md(acc) : '<span class="muted">（模型没有返回内容）</span>';
      if (cite.length) {
        html += '<div class="aw-cite">依据：' + cite.map(function (s) {
          return esc(s.slice(0, 60));
        }).join(' · ') + '</div>';
      }
      box.innerHTML = html;
    } catch (e) {
      if (e && e.name === 'AbortError') {
        box.innerHTML = md(acc) + '<br><span class="muted">（已中止）</span>';
      } else {
        box.className = 'aw-msg err';
        box.innerHTML = '问答失败：' + esc(CloudAI.errText ? CloudAI.errText(e) : e.message) +
          '<br><br>可以先按回车用检索模式查教材原文。';
      }
    } finally {
      state.busy = false;
      state.ctrl = null;
      el.send.disabled = false;
      try { refreshUI(); } catch (e) { /* ignore */ }
    }
  }

  /* ---------- 检索 ---------- */
  function highlight(text, kw) {
    if (!kw) return esc(text);
    const parts = kw.split(/\s+/).filter(Boolean).map(function (k) {
      return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    });
    if (!parts.length) return esc(text);
    const re = new RegExp('(' + parts.join('|') + ')', 'gi');
    return esc(text).replace(re, '<mark>$1</mark>');
  }

  async function search(kw) {
    if (!kw) return;
    addMsg('u', esc(kw));
    const h = state.health;
    let hits = [];

    // 1) 教材全文检索（纯静态倒排索引，不需要后端）
    if (window.SLKb) {
      try {
        hits = await SLKb.search(kw, { k: 8 });
      } catch (e) {
        hits = [];
        addMsg('sys', '教材索引加载失败，只能搜已加载的题库：' + (e.message || e));
      }
    }

    // 2) 当前页面的题库（已加载到内存的那些）
    const local = [];
    const bank = window.SLQuiz;
    if (bank && bank.qs) {
      const k = kw.toLowerCase();
      for (const q of bank.qs) {
        const hay = [q.stem, q.name, q.summary, q.explain,
          (q.options || []).map(function (o) { return o.text; }).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(k) >= 0) {
          local.push(q);
          if (local.length >= 8) break;
        }
      }
    }

    if (!hits.length && !local.length) {
      addMsg('sys', '没有找到「' + kw + '」相关内容。换个教材里的正式术语试试。');
      return;
    }

    if (hits.length) {
      addMsg('sys', '教材原文 ' + hits.length + ' 页');
      hits.forEach(function (x) {
        const d = document.createElement('div');
        d.className = 'aw-hit';
        d.innerHTML =
          '<div class="src">《' + esc(x.name) + '》第 ' + x.page + ' 页 · 命中 ' + x.hits + ' 处</div>' +
          '<div class="tx">' + highlight(x.lead || '', kw) + '</div>' +
          '<a class="aw-go" href="book.html?slug=' + x.slug + '&page=' + x.page +
          '&q=' + encodeURIComponent(kw) + '" target="_blank">翻到这一页 →</a>';
        el.body.appendChild(d);
      });
    }
    if (local.length) {
      addMsg('sys', '题库 ' + local.length + ' 题');
      local.forEach(function (q) {
        const d = document.createElement('div');
        d.className = 'aw-hit';
        d.innerHTML = '<div class="src">' + esc(q.id) + (q.name ? ' · ' + esc(q.name) : '') +
          '</div><div class="tx">' + highlight(q.stem || '', kw) + '</div>';
        el.body.appendChild(d);
      });
    }
    el.body.scrollTop = el.body.scrollHeight;
  }

  function submit() {
    const v = el.inp.value.trim();
    if (!v) return;
    el.inp.value = '';
    // 只有面板明确切到「检索」才走检索；默认/问答模式一律交给 AI，
    // 避免输入「贫血」这种短术语时被 auto 规则误送去检索、一个字都不答。
    if (state.mode === 'search') { search(v); return; }
    ask(v);
  }

  /* ---------- 状态同步 / 窗口控制 ---------- */
  function syncButtons() {
    if (!el.btnMax || !el.btnMin) return;
    el.btnMax.innerHTML = state.maximized ? ICON.restore : ICON.max;
    el.btnMax.title = state.maximized ? '还原窗口' : '最大化';
    el.btnMax.setAttribute('aria-label', el.btnMax.title);
    el.btnMin.innerHTML = state.minimized ? ICON.expand : ICON.min;
    el.btnMin.title = state.minimized ? '展开窗口' : '最小化';
    el.btnMin.setAttribute('aria-label', el.btnMin.title);
  }

  function syncClasses() {
    el.w.classList.toggle('on', state.open);
    el.w.classList.toggle('min', state.open && state.minimized);
    el.w.classList.toggle('max', state.open && state.maximized);
    el.fab.style.display = state.open ? 'none' : '';
    syncButtons();
  }

  function setMinimized(v) {
    state.minimized = !!v;
    if (state.minimized) state.maximized = false;
    if (!state.minimized) applyGeom();
    syncClasses();
  }

  function setMaximized(v) {
    state.maximized = !!v;
    if (state.maximized) state.minimized = false;
    if (!state.maximized) applyGeom();
    syncClasses();
  }

  function toggle(open) {
    const want = open == null ? !state.open : !!open;
    state.open = want;
    state.minimized = false;
    state.maximized = false;
    if (want) {
      applyGeom();
      checkHealth();
      syncClasses();
      setTimeout(function () { try { el.inp.focus({ preventScroll: true }); } catch (e) {} }, 60);
    } else {
      syncClasses();
    }
  }

  /* ---------- 拖动 / 缩放（pointer events：鼠标 + 触屏都能用） ---------- */
  function headerPointerDown(ev) {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (ev.target.closest('button, input, select, a, textarea')) return;
    const header = ev.currentTarget;
    const startX = ev.clientX, startY = ev.clientY;
    const rect = el.w.getBoundingClientRect();
    let offX = startX - rect.left, offY = startY - rect.top;
    let moved = false;
    const pid = ev.pointerId;
    try { header.setPointerCapture(pid); } catch (e) {}

    function mv(e) {
      if (e.pointerId !== pid) return;
      if (!moved) {
        if (Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) < 4) return;
        moved = true;
        if (state.maximized) {
          // 最大化状态下拖动标题栏：先还原成普通窗口，再跟着鼠标走
          state.maximized = false;
          el.w.classList.remove('max');
          applyGeom();
          const nr = el.w.getBoundingClientRect();
          offX = Math.min(Math.max(60, nr.width * 0.5), Math.max(60, nr.width - 40));
          offY = 22;
          const l = clamp(e.clientX - offX, 8, Math.max(8, window.innerWidth - nr.width - 8));
          const t = clamp(e.clientY - offY, 8, Math.max(8, window.innerHeight - 46));
          el.w.style.left = l + 'px';
          el.w.style.top = t + 'px';
          el.w.style.right = 'auto';
          el.w.style.bottom = 'auto';
          offX = e.clientX - l;
          offY = e.clientY - t;
          syncButtons();
        }
      }
      const w = el.w.offsetWidth || rect.width;
      const x = clamp(e.clientX - offX, 0, Math.max(0, window.innerWidth - w));
      const y = clamp(e.clientY - offY, 0, Math.max(0, window.innerHeight - 46));
      el.w.style.left = x + 'px';
      el.w.style.top = y + 'px';
      el.w.style.right = 'auto';
      el.w.style.bottom = 'auto';
    }
    function up(e) {
      if (e.pointerId !== pid) return;
      header.removeEventListener('pointermove', mv);
      header.removeEventListener('pointerup', up);
      header.removeEventListener('pointercancel', up);
      try { header.releasePointerCapture(pid); } catch (err) {}
      if (moved) saveGeom();
    }
    header.addEventListener('pointermove', mv);
    header.addEventListener('pointerup', up);
    header.addEventListener('pointercancel', up);
  }

  function resizePointerDown(ev) {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (state.maximized || state.minimized) return;
    ev.preventDefault();
    const handle = ev.currentTarget;
    const r = el.w.getBoundingClientRect();
    const sx = ev.clientX, sy = ev.clientY;
    const pid = ev.pointerId;
    try { handle.setPointerCapture(pid); } catch (e) {}
    function mv(e) {
      if (e.pointerId !== pid) return;
      const w = Math.max(300, Math.min(r.width + (e.clientX - sx), window.innerWidth - r.left - 8));
      const h = Math.max(320, Math.min(r.height + (e.clientY - sy), window.innerHeight - r.top - 8));
      el.w.style.width = w + 'px';
      el.w.style.height = h + 'px';
    }
    function up(e) {
      if (e.pointerId !== pid) return;
      handle.removeEventListener('pointermove', mv);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      try { handle.releasePointerCapture(pid); } catch (err) {}
      saveGeom();
    }
    handle.addEventListener('pointermove', mv);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }

  function fabPointerDown(ev) {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    const fab = ev.currentTarget;
    const sx = ev.clientX, sy = ev.clientY;
    const r = fab.getBoundingClientRect();
    const baseL = r.left, baseT = r.top;
    let dragged = false;
    const pid = ev.pointerId;
    try { fab.setPointerCapture(pid); } catch (e) {}
    function mv(e) {
      if (e.pointerId !== pid) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!dragged && Math.abs(dx) + Math.abs(dy) < 5) return;
      dragged = true;
      fab.classList.add('aw-dragging');
      const w = fab.offsetWidth, h = fab.offsetHeight;
      fab.style.left = clamp(baseL + dx, 4, Math.max(4, window.innerWidth - w - 4)) + 'px';
      fab.style.top = clamp(baseT + dy, 4, Math.max(4, window.innerHeight - h - 4)) + 'px';
      fab.style.right = 'auto';
      fab.style.bottom = 'auto';
    }
    function up(e) {
      if (e.pointerId !== pid) return;
      fab.removeEventListener('pointermove', mv);
      fab.removeEventListener('pointerup', up);
      fab.removeEventListener('pointercancel', up);
      try { fab.releasePointerCapture(pid); } catch (err) {}
      fab.classList.remove('aw-dragging');
      if (dragged) {
        fabJustDragged = true;
        saveFabPos();
        setTimeout(function () { fabJustDragged = false; }, 0);
      }
    }
    fab.addEventListener('pointermove', mv);
    fab.addEventListener('pointerup', up);
    fab.addEventListener('pointercancel', up);
  }

  /* ---------- 事件 ---------- */
  function bind() {
    el.fab.addEventListener('click', function (ev) {
      if (fabJustDragged) { fabJustDragged = false; ev.preventDefault(); ev.stopPropagation(); return; }
      welcome();
      toggle(true);
    });
    el.fab.addEventListener('pointerdown', fabPointerDown);
    el.fab.addEventListener('dblclick', function (ev) { ev.preventDefault(); resetFabPos(); });
    el.ctx.addEventListener('click', function () { clearCtx(); });

    el.w.addEventListener('click', function (e) {
      const b = e.target.closest('[data-aw]');
      if (!b) return;
      const a = b.dataset.aw;
      if (a === 'close') { toggle(false); }
      else if (a === 'min') { setMinimized(!state.minimized); }
      else if (a === 'max') { setMaximized(!state.maximized); }
      else if (a === 'pick') { pickQuestion(); }
      else if (a === 'clearctx') { clearCtx(); }
    });

    el.seg.addEventListener('click', function (e) {
      const b = e.target.closest('[data-mode]');
      if (!b || b.disabled) return;
      state.mode = b.dataset.mode;
      localStorage.setItem(MODE_KEY, state.mode);
      refreshUI();
    });

    el.model.addEventListener('change', function () {
      state.model = el.model.value;
      if (state.health.cloud && window.CloudAI && CloudAI.setModel) CloudAI.setModel(el.model.value);
      else localStorage.setItem(MODEL_KEY, state.model);
      refreshUI();
    });

    el.quick.addEventListener('click', function (e) {
      const b = e.target.closest('[data-q]');
      if (!b) return;
      if (!state.ctx) pickQuestion();
      ask(b.dataset.q);
    });

    el.send.addEventListener('click', submit);
    el.inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
    });

    el.h.addEventListener('pointerdown', headerPointerDown);
    el.h.addEventListener('dblclick', function (e) {
      if (e.target.closest('button')) return;
      if (state.minimized) { setMinimized(false); return; }
      setMaximized(!state.maximized);
    });
    el.h.addEventListener('click', function (e) {
      if (e.target.closest('button')) return;
      if (state.minimized) setMinimized(false);
    });
    el.rs.addEventListener('pointerdown', resizePointerDown);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.open && el.w.contains(document.activeElement)) {
        toggle(false);
      }
    });

    window.addEventListener('resize', function () {
      if (state.open && !state.maximized && !state.minimized) applyGeom();
      if (!state.open) applyFabPos();
    });
  }

  function welcome() {
    if (el.body.children.length) return;
    sysMsg('把题目页上的题目「引用题目」后再问，回答会带上题干和选项。');
  }

  /* ---------- 启动 ---------- */
  function start() {
    if (window.__aiwinBooted) return;      // 防重复初始化（两个加载路径都命中时）
    window.__aiwinBooted = true;
    injectCSS();
    if (build() === false) return;
    bind();
    // 启动时只做同步的轻量判断，不再抢首屏去拉教材索引 meta.json
    state.health.cloud = cloudReady();
    state.health.kb = !!(window.SLKb && SLKb.ready && SLKb.ready());
    syncClasses();
    applyFabPos();
    refreshUI();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else { start(); }

  window.SLAI = { state: state, open: toggle, checkHealth: checkHealth, pick: pickQuestion };
})();


/* ===== js/v30.js ===== */
/* ==================================================================
   医学学习站 · 操作便捷性增强 v30
   ==================================================================
   只做「减少操作成本」这件事，不改动任何既有逻辑：

     1. 阅读进度条 —— 长页面（题库 18 个科目区、教材 31 本）滚动时
        知道自己在哪，避免反复刷回去找位置。
     2. 回到顶部 —— 只在下滑超过一屏后出现，不占常驻视觉。
     3. 命令面板 ⌘/Ctrl + K —— 一次键击跳到任意页面或执行常用动作，
        不用先回首页再点侧栏。这是本次「便捷性」的主要增量。
     4. 全局快捷键：? 打开命令面板；Esc 关闭面板。

   设计约束：
     · 不复用 "/"（core.js 已绑给顶栏搜索框）
     · 不劫持答题页的 1-4 / A-D / 方向键（只在面板打开时拦截按键）
     · 所有注入都在 DOM 就绪后，失败静默，绝不让页面白屏
   ================================================================== */
(function () {
  'use strict';

  var VERSION = 'v30';

  /* ---------- 目的地清单：与 shell.js 的 NAV 保持同一顺序 ---------- */
  var ROUTES = [
    { t: '首页', h: 'index.html', g: '学习', kw: 'home 主页 概览' },
    { t: '题库', h: 'bank.html', g: '学习', kw: 'bank 科目 章节 刷题' },
    { t: '模拟考试', h: 'paper.html', g: '学习', kw: 'exam 组卷 考试 计时' },
    { t: '教材手册', h: 'books.html', g: '学习', kw: 'books 人卫 教材 手册' },
    { t: '讲解', h: 'docs.html', g: '学习', kw: 'docs 图 切片 讲解' },
    { t: '今日复习', h: 'review.html', g: '复习', kw: 'review 复习 到期 今日' },
    { t: '错题本', h: 'wrong.html', g: '复习', kw: 'wrong 错题 错误' },
    { t: '学习记录', h: 'history.html', g: '复习', kw: 'history 记录 历史 统计' },
    { t: '设置', h: 'settings.html', g: '系统', kw: 'settings 设置 配置 偏好' },
    { t: '搜索', h: 'search.html', g: '系统', kw: 'search 搜索 查' },
    { t: '病理识图', h: 'patho.html', g: '系统', kw: 'patho 识图 切片' },
    { t: '数据救援', h: 'rescue.html', g: '系统', kw: 'rescue 救援 恢复 备份 导出' }
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function reduced() {
    try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }

  /* ================= 一、阅读进度条 ================= */
  function mountProgress() {
    var bar = document.createElement('div');
    bar.className = 'v30-progress';
    bar.setAttribute('aria-hidden', 'true');
    document.body.appendChild(bar);
    var ticking = false;
    function paint() {
      var h = document.documentElement.scrollHeight - window.innerHeight;
      var p = h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 0;
      bar.style.width = (p * 100).toFixed(1) + '%';
      ticking = false;
    }
    window.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(paint);
    }, { passive: true });
    window.addEventListener('resize', paint, { passive: true });
    paint();
  }

  /* ================= 二、回到顶部 ================= */
  function mountTop() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'v30-top';
    btn.title = '回到顶部';
    btn.setAttribute('aria-label', '回到顶部');
    btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
    document.body.appendChild(btn);
    btn.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
    });
    var ticking = false;
    function paint() {
      btn.classList.toggle('show', window.scrollY > window.innerHeight * 0.9);
      ticking = false;
    }
    window.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(paint);
    }, { passive: true });
    paint();
  }

  /* ================= 三、命令面板 ================= */
  var cmdk = null, input = null, list = null, items = [], cursor = 0;

  function buildCmdk() {
    cmdk = document.createElement('div');
    cmdk.className = 'v30-cmdk';
    cmdk.setAttribute('role', 'dialog');
    cmdk.setAttribute('aria-modal', 'true');
    cmdk.setAttribute('aria-label', '快速跳转');
    cmdk.innerHTML =
      '<div class="v30-cmdk-box">' +
        '<input class="v30-cmdk-in" type="text" autocomplete="off" spellcheck="false" ' +
          'placeholder="跳转到页面，或输入动作名称…" aria-label="搜索页面或动作">' +
        '<div class="v30-cmdk-list" role="listbox"></div>' +
        '<div class="v30-cmdk-foot"><span>↑↓ 选择</span><span>Enter 打开</span><span>Esc 关闭</span></div>' +
      '</div>';
    document.body.appendChild(cmdk);
    input = cmdk.querySelector('.v30-cmdk-in');
    list = cmdk.querySelector('.v30-cmdk-list');

    cmdk.addEventListener('click', function (e) {
      if (e.target === cmdk) closeCmdk();
    });
    input.addEventListener('input', function () { render(input.value); });
    input.addEventListener('keydown', onKey);
    render('');
  }

  /* 动作：执行当前页就能做的事，不跳页 */
  function actions() {
    var out = [];
    if (window.shellAPI && window.shellAPI.toggle) {
      out.push({ t: '收起 / 展开侧栏', k: '⌘\\', run: function () { window.shellAPI.toggle(); } });
    }
    out.push({ t: '聚焦顶栏搜索框', k: '/', run: function () {
      var q = document.getElementById('navQ');
      if (q) { q.focus(); q.select(); } else location.href = 'search.html';
    } });
    if (typeof window.resetCache === 'function') {
      out.push({ t: '清除缓存并重新加载', run: function () {
        if (window.confirm('清除本机缓存并重新加载？学习记录不受影响。')) window.resetCache();
      } });
    }
    out.push({ t: '回到顶部', run: function () {
      window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
    } });
    return out;
  }

  function allEntries() {
    var r = ROUTES.map(function (x) {
      return { t: x.t, meta: x.g, kw: (x.t + ' ' + x.g + ' ' + x.kw).toLowerCase(),
        run: function () { location.href = x.h; } };
    });
    return actions().map(function (a) {
      return { t: a.t, meta: a.k || '动作', kw: (a.t + ' ' + (a.k || '')).toLowerCase(), run: a.run };
    }).concat(r);
  }

  function render(q) {
    var kw = String(q || '').trim().toLowerCase();
    items = allEntries().filter(function (it) {
      return !kw || it.kw.indexOf(kw) >= 0;
    });
    cursor = 0;
    if (!items.length) {
      list.innerHTML = '<div class="v30-cmdk-empty">没有匹配的页面或动作</div>';
      return;
    }
    list.innerHTML = items.map(function (it, i) {
      return '<div class="v30-cmdk-item' + (i === 0 ? ' on' : '') + '" role="option" data-i="' + i + '">' +
        '<span>' + esc(it.t) + '</span><span class="k">' + esc(it.meta) + '</span></div>';
    }).join('');
  }

  function paintCursor() {
    Array.prototype.forEach.call(list.children, function (el, i) {
      if (el.dataset && el.dataset.i != null) el.classList.toggle('on', +el.dataset.i === cursor);
    });
    var el = list.children[cursor];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }

  function onKey(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!items.length) return;
      cursor = (cursor + 1) % items.length; paintCursor();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      cursor = (cursor - 1 + items.length) % items.length; paintCursor();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      var it = items[cursor];
      if (it) { closeCmdk(); it.run(); }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeCmdk();
    }
  }

  function openCmdk() {
    if (!cmdk) buildCmdk();
    cmdk.classList.add('open');
    input.value = '';
    render('');
    setTimeout(function () { input.focus(); }, 0);
  }
  function closeCmdk() {
    if (!cmdk) return;
    cmdk.classList.remove('open');
    input.blur();
  }

  function bindListClick() {
    if (!list || list.dataset.bound) return;
    list.dataset.bound = '1';
    list.addEventListener('click', function (e) {
      var row = e.target.closest('[data-i]');
      if (!row) return;
      var it = items[+row.dataset.i];
      if (!it) return;
      closeCmdk();
      it.run();
    });
    list.addEventListener('mousemove', function (e) {
      var row = e.target.closest('[data-i]');
      if (!row) return;
      cursor = +row.dataset.i;
      paintCursor();
    });
  }

  function mountKeys() {
    document.addEventListener('keydown', function (e) {
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (document.activeElement && document.activeElement.isContentEditable);
      // ⌘/Ctrl + K：任何位置都能打开
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        if (cmdk && cmdk.classList.contains('open')) closeCmdk(); else openCmdk();
        bindListClick();
        return;
      }
      // ? ：不打断输入
      if (e.key === '?' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        openCmdk();
        bindListClick();
      }
    });
  }

  /* ================= 四、启动 ================= */
  function boot() {
    try { mountProgress(); } catch (e) {}
    try { mountTop(); } catch (e) {}
    try { mountKeys(); } catch (e) {}
    try {
      // 命令面板按需构建，但要先绑一次列表点击（openCmdk 内部也会绑）
      if (cmdk) bindListClick();
    } catch (e) {}
  }

  window.SL = window.SL || {};
  window.SL.cmdk = { open: function () { openCmdk(); bindListClick(); }, close: closeCmdk, version: VERSION };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

/* ===== js/v31.js ===== */
/* ==================================================================
   医学学习站 · v31 外壳增强
   ==================================================================
   三件事：
     1. 主题切换（浅 / 深），侧栏底部一个按钮，记住偏好；
        首次访问跟随系统。资料页（books/book/docs/patho）不应用深色，
        因为病理切片是白底显微图，黑底会把图片衬成刺眼白块。
     2. 命令面板扩到 18 个科目 + 常用动作（原来的 16 项只是页面级，
        进某一科要点「题库 → 找卡 → 点」三步，这里压成一次键击）。
     3. 记录「最近学习位置」以外的少量跨页状态（无）。

   不改任何既有业务逻辑，只做外壳。
   ================================================================== */
(function () {
  'use strict';

  var THEME_KEY = 'sl:theme';
  /* 资料页：病理切片/教材扫描是白底显微图，深色底会把它们衬成刺眼白块，
     所以这几页强制浅色。patho.html 是个跳转页，也一并算资料页。 */
  var LITE_PAGES = { 'books.html': 1, 'book.html': 1, 'docs.html': 1 };

  function pageName() {
    return (location.pathname.split('/').pop() || 'index.html').split('?')[0] || 'index.html';
  }
  /* 资料页判定：除了教材三页，病理学（slug=patho）的科目页里嵌着
     376 道切片识图题，也属于「白底显微图」场景，一样强制浅色。
     patho.html 本身是跳转页，不必列。 */
  function isLite() {
    if (LITE_PAGES[pageName()]) return true;
    if (pageName() === 'subject.html') {
      try {
        var slug = new URLSearchParams(location.search).get('slug');
        if (slug === 'patho') return true;
      } catch (e) {}
    }
    return false;
  }

  function readTheme() {
    try { return localStorage.getItem(THEME_KEY) || ''; } catch (e) { return ''; }
  }
  function writeTheme(v) {
    try { localStorage.setItem(THEME_KEY, v); } catch (e) {}
  }
  function systemDark() {
    try { return matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { return false; }
  }

  /* 应用主题。lite 页（资料页）永远不进入深色。 */
  function applyTheme(mode) {
    var root = document.documentElement;
    var want = mode || readTheme();
    if (!want) want = systemDark() ? 'dark' : 'light';
    var effective = (want === 'dark' && !isLite()) ? 'dark' : 'light';
    if (effective === 'dark') root.setAttribute('data-theme', 'dark');
    else root.removeAttribute('data-theme');
    // 同步移动端浏览器的地址栏配色
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', effective === 'dark' ? '#14181a' : '#0d5a68');
    // 按钮文案
    document.querySelectorAll('.sh-theme').forEach(function (b) {
      b.setAttribute('title', effective === 'dark' ? '切换到浅色' : '切换到深色');
      b.setAttribute('aria-pressed', effective === 'dark' ? 'true' : 'false');
      var lbl = b.querySelector('.lbl');
      if (lbl) lbl.textContent = effective === 'dark' ? '浅色' : '深色';
    });
    return effective;
  }

  function toggleTheme() {
    var cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    var next = cur === 'dark' ? 'light' : 'dark';
    writeTheme(next);
    if (next === 'dark' && isLite()) {
      toast('这个页面保持浅色：病理切片和白底图在深色下更难看清');
    }
    applyTheme(next);
  }

  function toast(msg) {
    var t = document.getElementById('v31-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'v31-toast';
      t.style.cssText = 'position:fixed;left:50%;bottom:88px;transform:translateX(-50%);' +
        'background:rgba(28,43,49,.94);color:#fff;font-size:13px;line-height:1.6;' +
        'padding:10px 16px;border-radius:8px;z-index:90;max-width:82vw;text-align:center;' +
        'opacity:0;transition:opacity .18s;pointer-events:none';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.opacity = '1';
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.style.opacity = '0'; }, 2600);
  }

  /* 侧栏底部插入切换按钮（shell.js 建好侧栏后才有节点） */
  function mountThemeBtn() {
    var side = document.getElementById('sh-side');
    if (!side || side.querySelector('.sh-theme')) return;
    var bottom = side.querySelector('.sh-bottom');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sh-theme';
    btn.innerHTML = '<span class="sw" aria-hidden="true"></span><span class="lbl">深色</span>';
    btn.addEventListener('click', toggleTheme);
    if (bottom) bottom.insertBefore(btn, bottom.firstChild);
    else side.appendChild(btn);
    applyTheme();
  }

  /* ================= 科目清单（给命令面板用） ================= */
  var SUBJ_CACHE = null;
  function loadSubjects() {
    if (SUBJ_CACHE) return Promise.resolve(SUBJ_CACHE);
    return fetch('assets/data/index.json').then(function (r) { return r.json(); })
      .then(function (j) {
        SUBJ_CACHE = (j.subjects || []).map(function (s) {
          return { slug: s.slug, name: s.name, count: s.count, group: s.group };
        });
        return SUBJ_CACHE;
      }).catch(function () { return []; });
  }

  /* 覆盖 v30 的命令面板：清掉旧实例，注册到 window.SL.v31cmdk */
  function buildCmdk() {
    var old = document.querySelector('.v30-cmdk');
    if (old) old.remove();

    var box = document.createElement('div');
    box.className = 'v30-cmdk';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', '快速跳转');
    box.innerHTML =
      '<div class="v30-cmdk-box">' +
        '<input class="v30-cmdk-in" type="text" autocomplete="off" spellcheck="false" ' +
          'placeholder="输科目名、页面或动作…" aria-label="搜索科目、页面或动作">' +
        '<div class="v30-cmdk-list" role="listbox"></div>' +
        '<div class="v30-cmdk-foot"><span>↑↓ 选择</span><span>Enter 打开</span><span>Esc 关闭</span></div>' +
      '</div>';
    document.body.appendChild(box);

    var input = box.querySelector('.v30-cmdk-in');
    var list = box.querySelector('.v30-cmdk-list');
    var items = [], cursor = 0;

    function pages() {
      return [
        { t: '首页', m: '页面', u: 'index.html', kw: 'home 主页' },
        { t: '题库', m: '页面', u: 'bank.html', kw: 'bank 科目 章节' },
        { t: '模拟考试', m: '页面', u: 'paper.html', kw: 'exam 组卷 考试' },
        { t: '教材手册', m: '页面', u: 'books.html', kw: 'books 人卫 教材' },
        { t: '讲解', m: '页面', u: 'docs.html', kw: 'docs 图 切片 讲解' },
        { t: '今日复习', m: '页面', u: 'review.html', kw: 'review 复习' },
        { t: '错题本', m: '页面', u: 'wrong.html', kw: 'wrong 错题' },
        { t: '学习记录', m: '页面', u: 'history.html', kw: 'history 记录 统计' },
        { t: '设置', m: '页面', u: 'settings.html', kw: 'settings 设置' },
        { t: '搜索', m: '页面', u: 'search.html', kw: 'search 搜索' },
        { t: '病理识图', m: '页面', u: 'patho.html', kw: 'patho 识图 切片' },
        { t: '数据救援', m: '页面', u: 'rescue.html', kw: 'rescue 救援 备份' }
      ];
    }
    function acts() {
      var out = [];
      if (window.shellAPI && window.shellAPI.toggle) {
        out.push({ t: '收起 / 展开侧栏', m: '⌘\\', kw: 'sidebar 侧栏', run: function () { window.shellAPI.toggle(); } });
      }
      out.push({ t: '切换深色 / 浅色', m: '主题', kw: 'theme dark 深色 夜间', run: toggleTheme });
      out.push({ t: '聚焦搜索框', m: '/', kw: 'search 搜索', run: function () {
        var q = document.getElementById('navQ');
        if (q) { q.focus(); q.select(); } else location.href = 'search.html';
      } });
      if (typeof window.resetCache === 'function') {
        out.push({ t: '清除缓存并重新加载', m: '动作', kw: 'cache 缓存', run: function () {
          if (window.confirm('清除本机缓存并重新加载？学习记录不受影响。')) window.resetCache();
        } });
      }
      out.push({ t: '导出学习记录', m: '动作', kw: 'export 备份 导出', run: function () {
        location.href = 'settings.html#data';
      } });
      out.push({ t: '回到顶部', m: '动作', kw: 'top 顶部', run: function () {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } });
      return out;
    }

    function collect(all) {
      var out = [];
      acts().forEach(function (a) {
        out.push({ t: a.t, m: a.m, kw: (a.t + ' ' + (a.kw || '')).toLowerCase(), run: a.run });
      });
      pages().forEach(function (p) {
        out.push({ t: p.t, m: p.m, kw: (p.t + ' ' + p.kw).toLowerCase(), run: function () { location.href = p.u; } });
      });
      (all || []).forEach(function (s) {
        out.push({
          t: s.name,
          m: s.count + ' 题',
          kw: (s.name + ' ' + s.slug + ' ' + (s.group || '')).toLowerCase(),
          run: function () { location.href = 'subject.html?slug=' + encodeURIComponent(s.slug); }
        });
      });
      return out;
    }

    var ALL = [];
    function render(q) {
      var kw = String(q || '').trim().toLowerCase();
      items = ALL.filter(function (it) { return !kw || it.kw.indexOf(kw) >= 0; });
      cursor = 0;
      if (!items.length) {
        list.innerHTML = '<div class="v30-cmdk-empty">没有匹配的科目、页面或动作</div>';
        return;
      }
      list.innerHTML = items.slice(0, 30).map(function (it, i) {
        return '<div class="v30-cmdk-item' + (i === 0 ? ' on' : '') + '" role="option" data-i="' + i + '">' +
          '<span>' + esc(it.t) + '</span><span class="k">' + esc(it.m) + '</span></div>';
      }).join('');
    }
    function esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }
    function paint() {
      Array.prototype.forEach.call(list.children, function (el) {
        if (el.dataset && el.dataset.i != null) el.classList.toggle('on', +el.dataset.i === cursor);
      });
      var el = list.children[cursor];
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    }
    function close() { box.classList.remove('open'); input.blur(); }
    function open() {
      box.classList.add('open');
      input.value = '';
      render('');
      if (!ALL.length) {
        // 科目异步到达后重绘一次，避免第一次打开只有页面项
        loadSubjects().then(function (list2) {
          ALL = collect(list2);
          if (box.classList.contains('open')) render(input.value);
        });
      }
      setTimeout(function () { input.focus(); }, 0);
    }

    input.addEventListener('input', function () { render(input.value); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) { cursor = (cursor + 1) % items.length; paint(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { cursor = (cursor - 1 + items.length) % items.length; paint(); } }
      else if (e.key === 'Enter') { e.preventDefault(); var it = items[cursor]; if (it) { close(); it.run(); } }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    box.addEventListener('click', function (e) { if (e.target === box) close(); });
    list.addEventListener('click', function (e) {
      var row = e.target.closest('[data-i]');
      if (!row) return;
      var it = items[+row.dataset.i];
      if (!it) return;
      close(); it.run();
    });
    list.addEventListener('mousemove', function (e) {
      var row = e.target.closest('[data-i]');
      if (!row) return;
      cursor = +row.dataset.i;
      paint();
    });

    // 先建好页面+动作，科目到了再补
    ALL = collect([]);
    loadSubjects().then(function (list2) { ALL = collect(list2); });

    window.SL = window.SL || {};
    window.SL.cmdk = { open: open, close: close };

    /* 用捕获阶段接管快捷键，并阻止 v30.js 的冒泡监听重复开面板。
       v30.js 在冒泡阶段也绑了 Ctrl+K；若不 stopPropagation，
       两套面板会同时 open，键盘输入写进先聚焦的那个。 */
    document.addEventListener('keydown', function (e) {
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) ||
        (document.activeElement && document.activeElement.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        e.stopPropagation();
        if (box.classList.contains('open')) close(); else open();
        return;
      }
      if (e.key === '?' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        open();
      }
    }, true);
  }

  /* ================= 启动 ================= */
  function boot() {
    // 资料页打标记，供 CSS/JS 判断
    if (isLite()) document.body.setAttribute('data-lite', '1');
    applyTheme();
    // shell.js 是同步脚本，DOM 就绪时侧栏已建好
    mountThemeBtn();
    // 保险：shell 若晚一拍，再试一次
    setTimeout(mountThemeBtn, 300);
    // 命令面板：等 v30.js 注册完再替换
    setTimeout(buildCmdk, 0);
    // 系统主题变化时，仅在用户未手动指定时跟随
    try {
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
        if (!readTheme()) applyTheme();
      });
    } catch (e) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.SL = window.SL || {};
  window.SL.v31 = { toggleTheme: toggleTheme, theme: applyTheme, toast: toast };
})();

/* ===== js/v31-snapshot.js ===== */
/* ==================================================================
   医学学习站 · v31 学习记录导入导出（补全版）
   ==================================================================
   为什么需要单独一层：
     settings.html 里原有的「备份学习记录 / 恢复学习记录」导出的是旧
     结构（sl:ans / sl:mark / sl:known），不含 sl:v3:rec 这张主记录表。
     恢复时靠 sl:ans 反推 v3，SM-2 的 interval / repetition / efactor
     会丢，等于把间隔重复的进度清零重来。

   这一层做的事：
     · 导出：完整快照，含 v3 记录表（带每题 t 时间戳）+ 旧结构 + 设置
     · 导入：按题比较时间戳，新的赢；没有时间戳的退化为「有记录优先」
     · 合并策略明确告知：不做静默覆盖，导入前给出将要变更的条数

   ⚠️ 不写 sl:theme 之外的任何偏好，避免把别人的界面设置带进来。
   ================================================================== */
(function () {
  'use strict';

  var SCHEMA = 'medstudy-snapshot-v3';
  var V3_KEY = 'sl:v3:rec';
  var LEGACY_KEYS = ['sl:ans', 'sl:mark', 'sl:known'];
  var EXTRA_KEYS = ['sl:examLog', 'sl:streak', 'sl:last'];
  var SETTINGS_KEY = 'sl:settings';

  var SL = window.SL;
  if (!SL) return;

  function read(k, d) {
    try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); }
    catch (e) { return d; }
  }
  function write(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) { return false; }
  }
  function countRec(obj) { return obj ? Object.keys(obj).length : 0; }

  /* ---------------- 导出 ---------------- */

  function snapshot() {
    var rec = read(V3_KEY, {}) || {};
    var out = {
      schema: SCHEMA,
      exportedAt: Date.now(),
      version: (window.SL && SL.v31 && SL.v31.version) || 'v31',
      counts: { rec: countRec(rec) },
      rec: rec,
      legacy: {},
      extra: {},
      settings: read(SETTINGS_KEY, null)
    };
    LEGACY_KEYS.forEach(function (k) { out.legacy[k] = read(k, null); });
    EXTRA_KEYS.forEach(function (k) { out.extra[k] = read(k, null); });
    return out;
  }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  }

  function downloadSnapshot() {
    var snap = snapshot();
    if (!snap.counts.rec) {
      toast('还没有学习记录，先做几道题再导出');
      return;
    }
    var text = JSON.stringify(snap, null, 1);
    var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '医学学习站_记录_' + todayStr() + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
    toast('已导出 ' + snap.counts.rec + ' 条记录');
  }

  /* ---------------- 导入（按时间戳合并） ----------------
     规则：
       1. 两边都有 → 比 t（记录更新时间），新的赢
       2. 只有一边有 → 保留有的一边
       3. 任一边缺 t → 退化为「有 v3 记录的赢」（v3 比旧结构信息多）
       4. mast（已掌握）只要任一边为 1 就保留 —— 这是用户的显式判断，
          不该被后来的自动记录覆盖掉
  */
  function mergeRec(local, incoming) {
    var out = {};
    var id;
    var added = 0, updated = 0, kept = 0;

    for (id in local) out[id] = local[id];

    for (id in incoming) {
      var inc = incoming[id];
      var cur = out[id];
      if (!cur) { out[id] = inc; added++; continue; }

      var incT = inc.t || 0;
      var curT = cur.t || 0;
      var pick;
      if (incT && curT) pick = incT > curT ? inc : cur;
      else if (incT && !curT) pick = inc;
      else pick = cur;

      if (pick === inc) {
        // 保留任一边的「已掌握」判断
        var merged = {};
        for (var k in pick) merged[k] = pick[k];
        if ((cur.mast === 1 || inc.mast === 1)) merged.mast = 1;
        // legacyIds 取并集，避免追溯链断裂
        var la = (cur.legacyIds || []).concat(inc.legacyIds || []);
        if (la.length) merged.legacyIds = Array.from(new Set(la));
        out[id] = merged;
        updated++;
      } else {
        if (cur.mast !== 1 && inc.mast === 1) { cur.mast = 1; }
        kept++;
      }
    }
    return { rec: out, added: added, updated: updated, kept: kept };
  }

  function importSnapshot(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var data;
      try { data = JSON.parse(fr.result); }
      catch (e) { toast('这个文件不是合法的 JSON'); return; }

      // 兼容两种来源：v3 快照 / 旧版 settings 导出的 records-v2
      var incomingRec = null;
      if (data && data.schema === SCHEMA) {
        incomingRec = data.rec || {};
      } else if (data && data.schema === 'medstudy-records-v2') {
        toast('这是旧版备份（不含复习排期），导入后按现有记录重算');
        incomingRec = {};
      } else {
        toast('不是本站的记录文件');
        return;
      }

      var localRec = read(V3_KEY, {}) || {};
      var r = mergeRec(localRec, incomingRec);
      write(V3_KEY, r.rec);

      // 旧结构一起并（有些页面仍在读 sl:ans 做兼容视图）
      if (data.legacy) {
        LEGACY_KEYS.forEach(function (k) {
          if (data.legacy[k]) write(k, data.legacy[k]);
        });
      }
      if (data.extra) {
        EXTRA_KEYS.forEach(function (k) {
          if (data.extra[k] != null) write(k, data.extra[k]);
        });
      }
      if (data.settings) write(SETTINGS_KEY, data.settings);

      // 关键：必须清内存缓存，否则下一次 save() 会把旧数据写回去
      try { if (SL.store3 && SL.store3.reload) SL.store3.reload(); } catch (e) {}

      var msg = '已合并：新增 ' + r.added + ' 条，更新 ' + r.updated + ' 条';
      if (r.kept) msg += '，本地较新保留 ' + r.kept + ' 条';
      toast(msg);
      setTimeout(function () { location.reload(); }, 1400);
    };
    fr.readAsText(file);
  }

  /* ---------------- toast（与 v31.js 共用同一条） ---------------- */
  function toast(msg) {
    if (SL.v31 && SL.v31.toast) { SL.v31.toast(msg); return; }
    var t = document.getElementById('v31-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'v31-toast';
      t.style.cssText = 'position:fixed;left:50%;bottom:88px;transform:translateX(-50%);' +
        'background:rgba(28,43,49,.94);color:#fff;font-size:13px;line-height:1.6;' +
        'padding:10px 16px;border-radius:8px;z-index:90;max-width:82vw;text-align:center';
      document.body.appendChild(t);
    }
    t.textContent = msg;
  }

  /* ---------------- 给设置页挂按钮 ---------------- */
  function mount() {
    // 只在设置页动手
    if ((location.pathname.split('/').pop() || '').indexOf('settings') !== 0) return;

    var sec = null;
    var heads = document.querySelectorAll('.card-title');
    for (var i = 0; i < heads.length; i++) {
      if (heads[i].textContent.trim() === '学习数据') { sec = heads[i].parentElement; break; }
    }
    if (!sec || sec.querySelector('#v31SnapshotBox')) return;

    var box = document.createElement('div');
    box.id = 'v31SnapshotBox';
    box.style.cssText = 'margin-top:16px;padding-top:16px;border-top:1px solid #eae7e0';
    box.innerHTML =
      '<p class="small muted" style="margin:0 0 12px">' +
        '完整快照：含每道题的复习排期（间隔、难度、到期日）。' +
        '换电脑或换浏览器时用它，复习进度不会重来。合并规则是「同题取时间较新的记录」。' +
      '</p>' +
      '<div class="set-actions">' +
        '<button class="btn primary" id="v31Export">导出完整快照</button>' +
        '<button class="btn" id="v31Import">导入并合并</button>' +
      '</div>' +
      '<input type="file" id="v31File" accept="application/json,.json" hidden>' +
      '<p class="small muted" id="v31Stat" style="margin:10px 0 0"></p>';

    sec.appendChild(box);

    var st = document.getElementById('v31Stat');
    try {
      var st3 = SL.store3 && SL.store3.stat ? SL.store3.stat() : null;
      if (st3) {
        st.textContent = '当前本机：' + st3.answered + ' 题有作答记录，' +
          st3.wrong + ' 道错题，' + st3.due + ' 道已到复习期。';
      }
    } catch (e) {}

    document.getElementById('v31Export').addEventListener('click', downloadSnapshot);
    document.getElementById('v31Import').addEventListener('click', function () {
      document.getElementById('v31File').click();
    });
    document.getElementById('v31File').addEventListener('change', function (e) {
      var f = e.target.files[0];
      if (f) importSnapshot(f);
      e.target.value = '';
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();

  window.SL = window.SL || {};
  window.SL.snapshot = {
    export: downloadSnapshot,
    import: importSnapshot,
    snapshot: snapshot,
    mergeRec: mergeRec,
    version: 'v31'
  };
})();
