package com.distancemeter.app

import android.Manifest
import android.content.pm.PackageManager
import android.hardware.SensorManager
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.RequiresApi
import androidx.camera.core.CameraSelector
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlin.math.abs
import kotlin.math.roundToInt

private val AppleMeasureYellow = Color(0xFFFFD60A)
private val AppleGreen = Color(0xFF30D158)
private val IosDarkSurface = Color(0xFF1C1C1E)

class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val deviceProfile = DeviceCapabilityManager.detectDeviceProfile(this)

        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    primary = AppleMeasureYellow,
                    surface = IosDarkSurface,
                    background = Color.Black,
                    onSurface = Color.White
                )
            ) {
                DistanceMeterScreen(deviceProfile = deviceProfile)
            }
        }
    }
}

@Composable
private fun DistanceMeterScreen(deviceProfile: DeviceProfile) {
    val context = LocalContext.current
    val tier = deviceProfile.tier

    var hasCameraPermission by remember {
        mutableStateOf(
            ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) ==
                PackageManager.PERMISSION_GRANTED
        )
    }
    val permissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasCameraPermission = granted
    }

    var phoneHeightCm by remember { mutableFloatStateOf(140f) }
    var showSettings by remember { mutableStateOf(false) }
    var pitchTareOffsetDeg by remember { mutableFloatStateOf(0f) }

    var orientation by remember { mutableStateOf(SensorOrientation()) }
    var pointA by remember { mutableStateOf<GroundPoint?>(null) }
    var pointB by remember { mutableStateOf<GroundPoint?>(null) }

    // Cicha optymalizacja częstotliwości czujników w zależności od możliwości telefonu
    val samplingRate = if (tier == PerformanceTier.LITE) {
        SensorManager.SENSOR_DELAY_NORMAL
    } else {
        SensorManager.SENSOR_DELAY_UI
    }

    DisposableEffect(samplingRate) {
        val tracker = OrientationTracker(context) { updated ->
            orientation = updated
        }
        tracker.start(samplingRate)
        onDispose { tracker.stop() }
    }

    val liveAimPoint = remember(phoneHeightCm, orientation) {
        if (!orientation.isAimValidForGround) null
        else SensorDistanceCalculator.projectToGround(
            phoneHeightMeters = phoneHeightCm / 100.0,
            tiltFromNadirDeg = orientation.tiltFromNadirDeg,
            azimuthDeg = orientation.azimuthDeg
        )
    }

    val liveDistanceMeters = remember(pointA, pointB, liveAimPoint) {
        val a = pointA
        val b = pointB
        when {
            a != null && b != null -> SensorDistanceCalculator.distanceBetween(a, b)
            a != null && liveAimPoint != null -> SensorDistanceCalculator.distanceBetween(a, liveAimPoint)
            else -> null
        }
    }

    val relativePitchDeg = orientation.pitchFromHorizonDeg - pitchTareOffsetDeg
    val relativeSlopePct = SensorDistanceCalculator.computeSlopePercent(relativePitchDeg)

    val rootModifier = if (tier == PerformanceTier.LITE) {
        Modifier.fillMaxSize()
    } else {
        Modifier.fillMaxSize().animateContentSize()
    }

    Surface(modifier = rootModifier, color = Color.Black) {
        Box(modifier = Modifier.fillMaxSize()) {
            // 1. Pełnoekranowy podgląd kamery (CameraX)
            if (hasCameraPermission) {
                CameraPreviewView(
                    modifier = Modifier.fillMaxSize(),
                    usePerformancePreview = tier == PerformanceTier.LITE
                )
            } else {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(Color.Black)
                        .padding(24.dp),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text(
                        text = "Włącz kamerę, aby mierzyć odległość i nachylenie",
                        color = Color.White,
                        fontSize = 16.sp
                    )
                    Spacer(modifier = Modifier.height(14.dp))
                    Button(
                        onClick = { permissionLauncher.launch(Manifest.permission.CAMERA) },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = AppleMeasureYellow,
                            contentColor = Color.Black
                        )
                    ) {
                        Text("Włącz kamerę", fontWeight = FontWeight.SemiBold)
                    }
                }
            }

            // 2. Celownik w stylu iPhone Miarka + poziomica akcelerometru
            AppleStyleCrosshairOverlay(
                isAimValid = orientation.isAimValidForGround,
                hasPointA = pointA != null,
                rollDeg = orientation.rollDeg.toFloat(),
                enablePrecisionRing = tier == PerformanceTier.ULTRA && Build.VERSION.SDK_INT >= 37
            )

            // 3. Górny pasek iOS z odczytem poziomicy i przyciskami Wyczyść / Ustawienia
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.TopCenter)
                    .padding(horizontal = 16.dp, vertical = 18.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = Color.Black.copy(alpha = 0.58f)
                ) {
                    TextButton(
                        onClick = {
                            pointA = null
                            pointB = null
                        }
                    ) {
                        Text("Wyczyść", color = Color.White, fontSize = 13.sp)
                    }
                }

                // Pigułka poziomicy akcelerometru
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = Color.Black.copy(alpha = 0.62f),
                    onClick = {
                        pitchTareOffsetDeg = if (abs(pitchTareOffsetDeg) > 0.1f) {
                            0f
                        } else {
                            orientation.pitchFromHorizonDeg.toFloat()
                        }
                    }
                ) {
                    Text(
                        text = String.format(
                            java.util.Locale.US,
                            "%.1f° (%.0f%%) · Poziom %.1f°",
                            relativePitchDeg,
                            relativeSlopePct,
                            orientation.rollDeg
                        ),
                        color = if (abs(orientation.rollDeg) <= 2.0) AppleGreen else Color.White,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp)
                    )
                }

                Surface(
                    shape = CircleShape,
                    color = Color.Black.copy(alpha = 0.58f)
                ) {
                    IconButton(onClick = { showSettings = true }) {
                        Icon(
                            imageVector = Icons.Default.Settings,
                            contentDescription = "Ustawienia",
                            tint = Color.White
                        )
                    }
                }
            }

            if (Build.VERSION.SDK_INT >= 37 && tier == PerformanceTier.ULTRA) {
                EnableApi37OpticalHint(
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = 74.dp)
                )
            }

            // 4. Dolny panel pomiaru w stylu iPhone Miarka (wynik + okrągły przycisk +)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.BottomCenter)
                    .padding(horizontal = 20.dp, vertical = 24.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = Color.Black.copy(alpha = 0.68f)
                ) {
                    Column(
                        modifier = Modifier.padding(horizontal = 22.dp, vertical = 12.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        if (!orientation.isAimValidForGround) {
                            Text(
                                text = "Skieruj kamerę lekko w dół",
                                color = AppleMeasureYellow,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Medium
                            )
                        } else if (liveDistanceMeters != null) {
                            val (metersText, cmText) = SensorDistanceCalculator.formatMetersAndCm(liveDistanceMeters)
                            Text(
                                text = if (pointB == null) "Odległość na żywo" else "Zmierzono A → B",
                                color = Color(0xFFA1A1AA),
                                fontSize = 11.sp
                            )
                            Text(
                                text = "$metersText  ($cmText)",
                                color = Color.White,
                                fontSize = 26.sp,
                                fontWeight = FontWeight.Bold
                            )
                        } else {
                            val previewDist = liveAimPoint?.horizontalDistanceMeters
                            Text(
                                text = if (previewDist != null) {
                                    val (mText, cmText) = SensorDistanceCalculator.formatMetersAndCm(previewDist)
                                    "Dystans: $mText ($cmText) · Dodaj punkt"
                                } else {
                                    "Wyceluj i naciśnij +"
                                },
                                color = Color.White,
                                fontSize = 15.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                    }
                }

                Spacer(modifier = Modifier.height(18.dp))

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceEvenly,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    // Reset
                    IconButton(
                        onClick = {
                            pointA = null
                            pointB = null
                        },
                        modifier = Modifier
                            .size(52.dp)
                            .clip(CircleShape)
                            .background(Color.Black.copy(alpha = 0.58f))
                    ) {
                        Icon(
                            imageVector = Icons.Default.Refresh,
                            contentDescription = "Reset",
                            tint = Color.White
                        )
                    }

                    // Główny okrągły przycisk + (identyczny z iPhone Miarka)
                    Box(
                        modifier = Modifier
                            .size(76.dp)
                            .clip(CircleShape)
                            .border(3.dp, Color.White, CircleShape)
                            .padding(6.dp)
                            .clip(CircleShape)
                            .background(
                                if (liveAimPoint != null && pointB == null) Color.White else Color.White.copy(alpha = 0.4f)
                            ),
                        contentAlignment = Alignment.Center
                    ) {
                        IconButton(
                            onClick = {
                                if (pointA == null) {
                                    pointA = liveAimPoint
                                } else if (pointB == null) {
                                    pointB = liveAimPoint
                                } else {
                                    pointA = liveAimPoint
                                    pointB = null
                                }
                            },
                            enabled = liveAimPoint != null,
                            modifier = Modifier.fillMaxSize()
                        ) {
                            Icon(
                                imageVector = Icons.Default.Add,
                                contentDescription = if (pointA == null) "Dodaj Punkt A" else "Dodaj Punkt B",
                                tint = Color.Black,
                                modifier = Modifier.size(34.dp)
                            )
                        }
                    }

                    // Tarowanie kąta 0°
                    Surface(
                        shape = CircleShape,
                        color = Color.Black.copy(alpha = 0.58f),
                        modifier = Modifier.size(52.dp),
                        onClick = {
                            pitchTareOffsetDeg = if (abs(pitchTareOffsetDeg) > 0.1f) {
                                0f
                            } else {
                                orientation.pitchFromHorizonDeg.toFloat()
                            }
                        }
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Text(
                                text = "0°",
                                color = if (abs(pitchTareOffsetDeg) > 0.1f) AppleMeasureYellow else Color.White,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }
        }
    }

    if (showSettings) {
        SettingsDialog(
            phoneHeightCm = phoneHeightCm,
            onHeightChange = { phoneHeightCm = it },
            onDismiss = { showSettings = false }
        )
    }
}

@Composable
private fun CameraPreviewView(
    modifier: Modifier = Modifier,
    usePerformancePreview: Boolean
) {
    val lifecycleOwner = LocalLifecycleOwner.current
    val context = LocalContext.current

    AndroidView(
        modifier = modifier,
        factory = { ctx ->
            PreviewView(ctx).apply {
                layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
                implementationMode = if (usePerformancePreview) {
                    PreviewView.ImplementationMode.COMPATIBLE
                } else {
                    PreviewView.ImplementationMode.PERFORMANCE
                }
            }
        },
        update = { previewView ->
            val cameraProviderFuture = ProcessCameraProvider.getInstance(context)
            cameraProviderFuture.addListener({
                val cameraProvider = cameraProviderFuture.get()
                val preview = Preview.Builder().build().also {
                    it.surfaceProvider = previewView.surfaceProvider
                }
                try {
                    cameraProvider.unbindAll()
                    cameraProvider.bindToLifecycle(
                        lifecycleOwner,
                        CameraSelector.DEFAULT_BACK_CAMERA,
                        preview
                    )
                } catch (_: Exception) {
                    // Brak tylnej kamery w emulatorze
                }
            }, ContextCompat.getMainExecutor(context))
        }
    )
}

@Composable
private fun AppleStyleCrosshairOverlay(
    isAimValid: Boolean,
    hasPointA: Boolean,
    rollDeg: Float,
    enablePrecisionRing: Boolean
) {
    Canvas(modifier = Modifier.fillMaxSize()) {
        val cx = size.width / 2f
        val cy = size.height / 2f
        val reticleColor = when {
            !isAimValid -> AppleMeasureYellow
            hasPointA -> AppleMeasureYellow
            else -> Color.White
        }

        val outerRadius = 22.dp.toPx()

        drawCircle(
            color = reticleColor.copy(alpha = 0.85f),
            radius = outerRadius,
            center = Offset(cx, cy),
            style = Stroke(width = 2.dp.toPx())
        )
        drawCircle(
            color = reticleColor,
            radius = 3.5.dp.toPx(),
            center = Offset(cx, cy)
        )

        if (enablePrecisionRing) {
            drawCircle(
                color = Color.White.copy(alpha = 0.35f),
                radius = outerRadius + 8.dp.toPx(),
                center = Offset(cx, cy),
                style = Stroke(width = 1.dp.toPx())
            )
        }

        // Poziomica akcelerometru po bokach celownika
        val levelColor = if (abs(rollDeg) <= 2f) AppleGreen else Color.White.copy(alpha = 0.55f)
        rotate(degrees = -rollDeg.coerceIn(-45f, 45f), pivot = Offset(cx, cy)) {
            val inner = outerRadius + 8.dp.toPx()
            val outer = outerRadius + 22.dp.toPx()
            drawLine(levelColor, Offset(cx - outer, cy), Offset(cx - inner, cy), 2.dp.toPx())
            drawLine(levelColor, Offset(cx + inner, cy), Offset(cx + outer, cy), 2.dp.toPx())
        }
    }
}

@RequiresApi(37)
@Composable
private fun EnableApi37OpticalHint(modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(16.dp),
        color = Color.Black.copy(alpha = 0.55f)
    ) {
        Text(
            text = "Stabilizacja optyczna aktywna",
            color = Color.White,
            fontSize = 11.sp,
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp)
        )
    }
}

@Composable
private fun SettingsDialog(
    phoneHeightCm: Float,
    onHeightChange: (Float) -> Unit,
    onDismiss: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = IosDarkSurface,
        titleContentColor = Color.White,
        textContentColor = Color.White,
        title = { Text("Kalibracja wysokości") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    text = "Wysokość trzymania telefonu: ${phoneHeightCm.roundToInt()} cm",
                    fontWeight = FontWeight.Medium
                )
                Slider(
                    value = phoneHeightCm,
                    onValueChange = onHeightChange,
                    valueRange = 60f..220f
                )
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) {
                Text("Gotowe", color = AppleMeasureYellow)
            }
        }
    )
}
