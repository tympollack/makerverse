// lib/version/dart/spatial_deep_links.dart
part of makerverse_sdk;

/// Percentage coordinate in `[0, 100]` space.
class SpatialPoint {
  final double x;
  final double y;

  const SpatialPoint(this.x, this.y);

  bool get isValid => x.isFinite && y.isFinite && x >= 0 && x <= 100 && y >= 0 && y <= 100;

  Map<String, double> toCozyEventCoords() => {
        'coordinate_x': SpatialCoordinates.clampPercent(x),
        'coordinate_y': SpatialCoordinates.clampPercent(y),
      };
}

/// Unit-interval coordinate in `[0, 1]` space.
class NormalizedPoint {
  final double x;
  final double y;

  const NormalizedPoint(this.x, this.y);
}

/// Tagged product pin inside a spatial scene.
class SpatialPinTag {
  final String? id;
  final String productId;
  final String? postId;
  final double x;
  final double y;
  final String? label;
  final String? brandHandle;

  const SpatialPinTag({
    this.id,
    required this.productId,
    this.postId,
    required this.x,
    required this.y,
    this.label,
    this.brandHandle,
  });
}

/// Spatial coordinate conversion utilities shared across Makerverse, Cozy, and Critterverse.
abstract class SpatialCoordinates {
  static double clampPercent(double value) {
    if (!value.isFinite) return 0;
    if (value < 0) return 0;
    if (value > 100) return 100;
    return value;
  }

  static NormalizedPoint normalize(SpatialPoint point) {
    return NormalizedPoint(clampPercent(point.x) / 100, clampPercent(point.y) / 100);
  }

  static SpatialPoint denormalize(NormalizedPoint point) {
    return SpatialPoint(clampPercent(point.x * 100), clampPercent(point.y * 100));
  }

  static SpatialPoint pixelToPercent(double pxX, double pxY, double width, double height) {
    if (width <= 0 || height <= 0) {
      throw ArgumentError('Viewport width and height must be positive');
    }
    return SpatialPoint(clampPercent((pxX / width) * 100), clampPercent((pxY / height) * 100));
  }

  static double distance(SpatialPoint a, SpatialPoint b) {
    final dx = a.x - b.x;
    final dy = a.y - b.y;
    return sqrt(dx * dx + dy * dy);
  }

  static SpatialPoint clampBounds(SpatialPoint point, {double marginPercent = 4}) {
    final m = marginPercent.clamp(0.0, 49.0);
    final safeX = point.x.isFinite ? point.x : m;
    final safeY = point.y.isFinite ? point.y : m;
    return SpatialPoint(safeX.clamp(m, 100 - m), safeY.clamp(m, 100 - m));
  }
}

enum DeepLinkApp { makerverse, cozy, critterverse }

enum DeepLinkTargetType { brand, product, drop, spatialPin, nfcTap, hold }

class DeepLinkTarget {
  final DeepLinkTargetType type;
  final String? brandHandle;
  final String? productId;
  final String? batchId;
  final String? postId;
  final String? pinId;
  final String? holdId;
  final String? chipUid;
  final SpatialPoint? coordinates;
  final DeepLinkApp? sourceApp;

  const DeepLinkTarget({
    required this.type,
    this.brandHandle,
    this.productId,
    this.batchId,
    this.postId,
    this.pinId,
    this.holdId,
    this.chipUid,
    this.coordinates,
    this.sourceApp,
  });
}

class DeepLinkPair {
  final DeepLinkApp app;
  final String universalUrl;
  final String schemeUrl;
  final String webPath;
  final String fallbackUrl;

  const DeepLinkPair({
    required this.app,
    required this.universalUrl,
    required this.schemeUrl,
    required this.webPath,
    required this.fallbackUrl,
  });
}

/// Universal Link & custom URI scheme generators for Makerverse, Cozy, and Critterverse.
abstract class MakerverseDeepLinks {
  static const Map<DeepLinkApp, String> defaultOrigins = {
    DeepLinkApp.makerverse: 'https://makerverse.sunshade.icu',
    DeepLinkApp.cozy: 'https://cozy.sunshade.icu',
    DeepLinkApp.critterverse: 'https://critterverse.sunshade.icu',
  };

  static const Set<String> _forbiddenKeys = {'secret', 'cmac_secret_key', 'private_key', 'token'};

  static const Map<DeepLinkTargetType, String> _schemeHosts = {
    DeepLinkTargetType.brand: 'brand',
    DeepLinkTargetType.product: 'product',
    DeepLinkTargetType.drop: 'drop',
    DeepLinkTargetType.spatialPin: 'spatial_pin',
    DeepLinkTargetType.nfcTap: 'nfc_tap',
    DeepLinkTargetType.hold: 'hold',
  };

  static Map<String, String> _buildParams(DeepLinkTarget target) {
    final params = <String, String>{};
    if (target.productId != null) params['product'] = target.productId!.trim();
    if (target.batchId != null) params['batch'] = target.batchId!.trim();
    if (target.postId != null) params['post'] = target.postId!.trim();
    if (target.pinId != null) params['pin'] = target.pinId!.trim();
    if (target.holdId != null) params['hold'] = target.holdId!.trim();
    if (target.chipUid != null) params['uid'] = target.chipUid!.trim();
    if (target.coordinates != null && target.coordinates!.isValid) {
      params['x'] = target.coordinates!.x.toStringAsFixed(2);
      params['y'] = target.coordinates!.y.toStringAsFixed(2);
    }
    if (target.sourceApp != null) params['src'] = target.sourceApp!.name;
    return params;
  }

  static String _sanitizeSegment(String value) {
    final cleaned = value.trim().replaceFirst(RegExp(r'^@'), '');
    if (cleaned.isEmpty || cleaned.contains('..') || cleaned.contains('/') || cleaned.contains('\\')) {
      throw ArgumentError('Invalid path segment: "$value"');
    }
    return Uri.encodeComponent(cleaned);
  }

  static String _buildWebPath(DeepLinkTarget target) {
    final handle = target.brandHandle != null ? _sanitizeSegment(target.brandHandle!) : '';
    final params = _buildParams(target);
    final base = handle.isNotEmpty
        ? '/$handle'
        : (target.type == DeepLinkTargetType.spatialPin ? '/spatial' : '/products');
    return Uri(path: base, queryParameters: params.isEmpty ? null : params).toString();
  }

  static DeepLinkPair buildPair(
    DeepLinkTarget target, {
    DeepLinkApp app = DeepLinkApp.makerverse,
    String? originOverride,
    String? fallbackOrigin,
  }) {
    final origin = (originOverride ?? defaultOrigins[app]!).replaceAll(RegExp(r'/+$'), '');
    final fbOrigin =
        (fallbackOrigin ?? defaultOrigins[DeepLinkApp.makerverse]!).replaceAll(RegExp(r'/+$'), '');
    final webPath = _buildWebPath(target);
    final schemeParams = _buildParams(target);
    if (target.brandHandle != null) {
      schemeParams['brand'] = target.brandHandle!.trim().replaceFirst(RegExp(r'^@'), '');
    }
    schemeParams.removeWhere((k, _) => _forbiddenKeys.contains(k.toLowerCase()));
    final schemeUri = Uri(
      scheme: app.name,
      host: _schemeHosts[target.type] ?? 'product',
      queryParameters: schemeParams.isEmpty ? null : schemeParams,
    ).toString();

    return DeepLinkPair(
      app: app,
      universalUrl: '$origin$webPath',
      schemeUrl: schemeUri,
      webPath: webPath,
      fallbackUrl: '$fbOrigin$webPath',
    );
  }

  static DeepLinkPair buildCozySpatialPostLink(SpatialPinTag pin, {String? originOverride}) {
    return buildPair(
      DeepLinkTarget(
        type: DeepLinkTargetType.spatialPin,
        brandHandle: pin.brandHandle,
        productId: pin.productId,
        postId: pin.postId,
        pinId: pin.id,
        coordinates: SpatialPoint(
          SpatialCoordinates.clampPercent(pin.x),
          SpatialCoordinates.clampPercent(pin.y),
        ),
        sourceApp: DeepLinkApp.cozy,
      ),
      app: DeepLinkApp.cozy,
      originOverride: originOverride,
    );
  }
}
