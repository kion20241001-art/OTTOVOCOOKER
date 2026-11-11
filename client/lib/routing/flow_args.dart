const rootTabs = ['P05', 'P08', 'NFC_ACTION', 'P18', 'P19'];
const internalPages = {
  'P01',
  'P02',
  'P03',
  'P04',
  'P05',
  'P06',
  'P07',
  'P08',
  'P09',
  'P10',
  'P11',
  'P12',
  'P13',
  'P14',
  'P15',
  'P16',
  'P17',
  'P18',
  'P19',
  'P20',
  'P21',
  'P22',
  'P23',
  'P24',
  'P25',
  'P26',
  'P27',
  'P28',
  'P29',
  'P30',
  'P31',
  'P32',
};

class FlowArgs {
  final String originPage;
  final String? originEntityId;
  final String flowId;
  final String returnTarget;
  final String? draftId;
  final String flowRoot;
  FlowArgs({
    required this.originPage,
    required this.originEntityId,
    required this.flowId,
    required this.returnTarget,
    required this.draftId,
    required this.flowRoot,
  }) {
    if (!internalPages.contains(originPage) ||
        !internalPages.contains(returnTarget) ||
        !internalPages.contains(flowRoot) ||
        flowId.isEmpty) {
      throw ArgumentError('Internal return target required');
    }
  }
  factory FlowArgs.fromJson(Map<String, dynamic> j) => FlowArgs(
    originPage: j['origin_page'] as String,
    originEntityId: j['origin_entity_id'] as String?,
    flowId: j['flow_id'] as String,
    returnTarget: j['return_target'] as String,
    draftId: j['draft_id'] as String?,
    flowRoot: j['flow_root'] as String,
  );
  Map<String, dynamic> toJson() => {
    'origin_page': originPage,
    'origin_entity_id': originEntityId,
    'flow_id': flowId,
    'return_target': returnTarget,
    'draft_id': draftId,
    'flow_root': flowRoot,
  };

  void validateReturnFor(String page, Set<String> enabledFeatures) {
    final allowed = switch (page) {
      'P27' => {'P24', 'P26'},
      'P25' => {'P24'},
      'P26' => {'P25'},
      'P06' => {'P02', 'P29'},
      'P14' => {'P05', 'P11', 'P07', 'P13', 'P16', 'P31', 'P32'},
      'P02' => {'P05', 'P08', 'P18', 'P19', 'P28', 'P29'},
      _ => internalPages,
    };
    if (!allowed.contains(returnTarget)) {
      throw StateError('Return target outside flow');
    }
    const gated = {
      'P30': 'p30_objects',
      'P31': 'p31_object_cabinet',
      'P32': 'p32_relationships',
    };
    for (final candidate in [page, returnTarget]) {
      if (gated.containsKey(candidate) &&
          !enabledFeatures.contains(gated[candidate])) {
        throw StateError('Feature disabled');
      }
    }
  }
}

class SameStyleNavigation {
  // Android back and iOS close are the same transition. Only explicit acknowledgement opens P06.
  static const closeTarget = 'P02';
  static const acknowledgeTarget = 'P06';
}
