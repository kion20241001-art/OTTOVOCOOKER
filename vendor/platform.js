// The upstream file loader exposed unrestricted network/filesystem access.
// This build renders only local programmatic assets. External loaders are disabled.
module.exports={
  request(){throw new Error('External model loading is disabled in this build');},
  getFileSystemManager(){throw new Error('External model loading is disabled in this build');}
};
