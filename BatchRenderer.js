/**
 * BatchRenderer - a minimal WebGL2 renderer that batches colored rectangles
 * (and circles/arcs) into a single draw call per flush.
 *
 * Each vertex stores: x, y, r, g, b, a (6 floats = 24 bytes).
 * A rectangle = 2 triangles = 6 vertices.
 * A circle/arc = triangle fan of N segments = 3N vertices.
 *
 * Usage:
 *   batch.pushRect(x, y, w, h, r, g, b, a)
 *   batch.pushCircle(cx, cy, radius, r, g, b, a)
 *   batch.pushGradientRect(x, y, w, h, r1,g1,b1,a1, r2,g2,b2,a2)
 *   batch.flush()   // one GPU draw call for everything
 */
export class BatchRenderer {
  /**
   * Create a BatchRenderer.
   * Compiles the vertex/fragment shaders, creates a VAO and vertex buffer
   * (set up once so flush() only needs to re-bind the VAO), and enables
   * alpha blending.
   *
   * @param {WebGL2RenderingContext} gl - A WebGL2 context obtained from canvas.getContext('webgl2')
   */
  constructor(gl) {
    this.gl = gl;
    this.maxVertices = 600000;
    this.vertexData = new Float32Array(this.maxVertices * 6);
    this.vertexCount = 0;

    var VERT =
      'attribute vec2 a_position;' +
      'attribute vec4 a_color;' +
      'uniform vec2 u_resolution;' +
      'varying vec4 v_color;' +
      'void main() {' +
      '  vec2 clip = (a_position / u_resolution) * 2.0 - 1.0;' +
      '  gl_Position = vec4(clip * vec2(1, -1), 0, 1);' +
      '  v_color = a_color;' +
      '}';

    var FRAG =
      'precision mediump float;' +
      'varying vec4 v_color;' +
      'void main() {' +
      '  gl_FragColor = v_color;' +
      '}';

    this.program = this._createProgram(gl, VERT, FRAG);

    this.buffer = gl.createBuffer();
    this.vao = gl.createVertexArray();

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      this.vertexData.byteLength,
      gl.DYNAMIC_DRAW
    );

    var stride = 6 * 4;
    var aPos = gl.getAttribLocation(this.program, 'a_position');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, stride, 0);

    var aCol = gl.getAttribLocation(this.program, 'a_color');
    gl.enableVertexAttribArray(aCol);
    gl.vertexAttribPointer(aCol, 4, gl.FLOAT, false, stride, 2 * 4);

    gl.bindVertexArray(null);

    this.uResolution = gl.getUniformLocation(this.program, 'u_resolution');

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  /**
   * Push a single vertex into the buffer. Internal use only.
   * Each vertex is 6 floats: x, y, r, g, b, a.
   *
   * @param {number} x - Pixel X position
   * @param {number} y - Pixel Y position
   * @param {number} r - Red (0–1)
   * @param {number} g - Green (0–1)
   * @param {number} b - Blue (0–1)
   * @param {number} a - Alpha (0–1)
   */
  _pushVertex(x, y, r, g, b, a) {
    var i = this.vertexCount * 6;
    this.vertexData[i] = x;
    this.vertexData[i + 1] = y;
    this.vertexData[i + 2] = r;
    this.vertexData[i + 3] = g;
    this.vertexData[i + 4] = b;
    this.vertexData[i + 5] = a;
    this.vertexCount++;
  }

  /**
   * Push a solid-colored rectangle into the batch.
   * Draws as two triangles (6 vertices) with the same color.
   *
   * @param {number} x - Left edge in pixels
   * @param {number} y - Top edge in pixels
   * @param {number} w - Width in pixels
   * @param {number} h - Height in pixels
   * @param {number} r - Red (0–1)
   * @param {number} g - Green (0–1)
   * @param {number} b - Blue (0–1)
   * @param {number} a - Alpha (0–1, where 0 is fully transparent and 1 is opaque)
   */
  pushRect(x, y, w, h, r, g, b, a) {
    this._pushVertex(x, y, r, g, b, a);
    this._pushVertex(x + w, y, r, g, b, a);
    this._pushVertex(x, y + h, r, g, b, a);
    this._pushVertex(x + w, y, r, g, b, a);
    this._pushVertex(x + w, y + h, r, g, b, a);
    this._pushVertex(x, y + h, r, g, b, a);
  }

  /**
   * Push a filled arc (pie-slice / crescent) into the batch.
   * Draws as a triangle fan from the center point to each arc segment.
   *
   * @param {number} cx - Center X in pixels
   * @param {number} cy - Center Y in pixels
   * @param {number} radius - Radius in pixels
   * @param {number} r - Red (0–1)
   * @param {number} g - Green (0–1)
   * @param {number} b - Blue (0–1)
   * @param {number} a - Alpha (0–1)
   * @param {number} [startAngle=0] - Start angle in radians (0 = right, clockwise)
   * @param {number} [endAngle=2π] - End angle in radians
   * @param {number} [segments=32] - Number of triangle fan segments for a full circle;
   *   actual segments are scaled proportionally for partial arcs
   */
  pushArc(cx, cy, radius, r, g, b, a, startAngle, endAngle, segments) {
    if (startAngle === undefined) startAngle = 0;
    if (endAngle === undefined) endAngle = Math.PI * 2;
    if (segments === undefined) segments = 32;

    var angleRange = endAngle - startAngle;
    var actualSegments = Math.max(
      3,
      Math.round(segments * (angleRange / (Math.PI * 2)))
    );
    for (var i = 0; i < actualSegments; i++) {
      var a1 = startAngle + (i / actualSegments) * angleRange;
      var a2 = startAngle + ((i + 1) / actualSegments) * angleRange;
      this._pushVertex(cx, cy, r, g, b, a);
      this._pushVertex(
        cx + Math.cos(a1) * radius,
        cy + Math.sin(a1) * radius,
        r, g, b, a
      );
      this._pushVertex(
        cx + Math.cos(a2) * radius,
        cy + Math.sin(a2) * radius,
        r, g, b, a
      );
    }
  }

  /**
   * Push a filled circle into the batch.
   * Convenience wrapper around pushArc with default full-circle angles.
   *
   * @param {number} cx - Center X in pixels
   * @param {number} cy - Center Y in pixels
   * @param {number} radius - Radius in pixels
   * @param {number} r - Red (0–1)
   * @param {number} g - Green (0–1)
   * @param {number} b - Blue (0–1)
   * @param {number} a - Alpha (0–1)
   * @param {number} [segments=32] - Number of triangle fan segments
   */
  pushCircle(cx, cy, radius, r, g, b, a, segments) {
    this.pushArc(cx, cy, radius, r, g, b, a, 0, Math.PI * 2, segments);
  }

  /**
   * Push a vertical gradient rectangle into the batch.
   * Approximates the gradient by stacking N horizontal strip rects,
   * each colored with the interpolated value at its midpoint.
   * The gradient goes from color1 (top) to color2 (bottom).
   *
   * @param {number} x - Left edge in pixels
   * @param {number} y - Top edge in pixels
   * @param {number} w - Width in pixels
   * @param {number} h - Height in pixels
   * @param {number} r1 - Top red (0–1)
   * @param {number} g1 - Top green (0–1)
   * @param {number} b1 - Top blue (0–1)
   * @param {number} a1 - Top alpha (0–1)
   * @param {number} r2 - Bottom red (0–1)
   * @param {number} g2 - Bottom green (0–1)
   * @param {number} b2 - Bottom blue (0–1)
   * @param {number} a2 - Bottom alpha (0–1)
   * @param {number} [strips=20] - Number of horizontal strips to approximate the gradient
   */
  pushGradientRect(x, y, w, h, r1, g1, b1, a1, r2, g2, b2, a2, strips) {
    if (strips === undefined) strips = 20;
    for (var i = 0; i < strips; i++) {
      var t1 = i / strips;
      var t2 = (i + 1) / strips;
      var midT = (t1 + t2) * 0.5;
      this.pushRect(
        x, y + h * t1, w, h * (t2 - t1),
        r1 + (r2 - r1) * midT,
        g1 + (g2 - g1) * midT,
        b1 + (b2 - b1) * midT,
        a1 + (a2 - a1) * midT
      );
    }
  }

  /**
   * Clear the WebGL canvas to a solid color.
   * Also updates the viewport to match the current canvas dimensions.
   * Call this at the start of each frame before pushing any geometry.
   *
   * @param {number} r - Clear red (0–1)
   * @param {number} g - Clear green (0–1)
   * @param {number} b - Clear blue (0–1)
   * @param {number} a - Clear alpha (0–1)
   */
  clear(r, g, b, a) {
    var gl = this.gl;
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.clearColor(r, g, b, a);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /**
   * Upload all queued vertices to the GPU and render them in a single draw call.
   * Resets the vertex counter afterward so the batch is ready for the next frame.
   * If no vertices have been pushed, this is a no-op.
   *
   * The vertex shader converts pixel coordinates to WebGL clip space:
   *   1. Divide by canvas resolution → 0..1 range
   *   2. Multiply by 2 and subtract 1 → -1..+1 clip space
   *   3. Flip Y axis (multiply by -1) since canvas Y goes down but WebGL Y goes up
   */
  flush() {
    if (this.vertexCount === 0) return;

    var gl = this.gl;
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferSubData(
      gl.ARRAY_BUFFER,
      0,
      this.vertexData.subarray(0, this.vertexCount * 6)
    );

    gl.uniform2f(this.uResolution, gl.canvas.width, gl.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, this.vertexCount);
    gl.bindVertexArray(null);

    this.vertexCount = 0;
  }

  _createShader(gl, type, source) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('Shader compile error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  _createProgram(gl, vertSource, fragSource) {
    var vs = this._createShader(gl, gl.VERTEX_SHADER, vertSource);
    var fs = this._createShader(gl, gl.FRAGMENT_SHADER, fragSource);
    var program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('Program link error:', gl.getProgramInfoLog(program));
    }
    return program;
  }
}
